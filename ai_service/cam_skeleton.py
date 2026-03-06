import argparse
import os
from collections import deque
from datetime import datetime, timedelta, timezone

import cv2
import httpx
import numpy as np
import torch
import torch.nn as nn
from ultralytics import YOLO

from PIL import Image, ImageDraw, ImageFont
from dotenv import load_dotenv

load_dotenv()

BACKEND_URL = os.getenv("BACKEND_URL", "http://backend:3000")
AI_SHARED_KEY = os.getenv("AI_SHARED_KEY", "change-me")
DEVICE_ID = int(os.getenv("DEVICE_ID", "1"))
SUBJECT_ID = int(os.getenv("SUBJECT_ID", "1"))
KST = timezone(timedelta(hours=9))


class CNN1D_Model(nn.Module):
    def __init__(self, input_dim=68):
        super().__init__()
        self.conv1 = nn.Conv1d(input_dim, 128, 5, padding=2)
        self.bn1 = nn.BatchNorm1d(128)

        self.conv2 = nn.Conv1d(128, 256, 5, padding=2)
        self.bn2 = nn.BatchNorm1d(256)

        self.conv3 = nn.Conv1d(256, 256, 3, padding=1)
        self.bn3 = nn.BatchNorm1d(256)

        self.pool = nn.AdaptiveAvgPool1d(1)

        self.fc = nn.Sequential(
            nn.Linear(256, 128),
            nn.ReLU(),
            nn.Dropout(0.3),
            nn.Linear(128, 1)
        )

    def forward(self, x):
        x = x.permute(0, 2, 1)  # (B,F,T)
        x = torch.relu(self.bn1(self.conv1(x)))
        x = torch.relu(self.bn2(self.conv2(x)))
        x = torch.relu(self.bn3(self.conv3(x)))
        x = self.pool(x).squeeze(-1)
        return self.fc(x)


def get_korean_font(font_path: str, font_size: int):
    try:
        if font_path and os.path.exists(font_path):
            return ImageFont.truetype(font_path, font_size)
    except Exception:
        pass
    return ImageFont.load_default()


def put_korean_lines_bgr(img_bgr, lines, font: ImageFont, x=20, y=25, dy=30):
    img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(img_rgb)
    draw = ImageDraw.Draw(pil_img)

    for i, t in enumerate(lines):
        yy = y + i * dy
        draw.text((x + 1, yy + 1), t, font=font, fill=(0, 0, 0))
        draw.text((x, yy), t, font=font, fill=(255, 255, 255))

    out_rgb = np.array(pil_img)
    return cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)


def scale_kpt_to_640(kpt_17x2: np.ndarray, w: int, h: int) -> np.ndarray:
    out = kpt_17x2.astype(np.float32).copy()
    out[:, 0] = out[:, 0] * 640.0 / float(w)
    out[:, 1] = out[:, 1] * 640.0 / float(h)
    return out


def upright_score_frame(kpt_17x2_640: np.ndarray) -> float:
    sh = (kpt_17x2_640[5] + kpt_17x2_640[6]) * 0.5
    hip = (kpt_17x2_640[11] + kpt_17x2_640[12]) * 0.5
    v = sh - hip
    vx = abs(float(v[0]))
    vy = abs(float(v[1]))
    return vy / (vx + vy + 1e-6)


def build_feat_from_buf(x34_buf):
    window = np.stack(list(x34_buf), axis=0).astype(np.float32)  # (WIN,34)
    vel = np.zeros_like(window)
    vel[1:] = window[1:] - window[:-1]
    feat = np.concatenate([window, vel], axis=1).astype(np.float32)  # (WIN,68)
    return feat


# ======= 추가: 안전한 center / sitting / 무활동 / 배회 / hip_y 유틸 =======

def hip_y_from_kpt(kpt):
    """hip 중심 y (없으면 None)"""
    if kpt is None:
        return None
    kpt = np.asarray(kpt)
    if kpt.ndim != 2 or kpt.shape[0] < 17 or kpt.shape[1] < 2:
        return None
    return float((kpt[11, 1] + kpt[12, 1]) * 0.5)


def get_center_640(kpt):
    if kpt is None:
        return None
    kpt = np.asarray(kpt)
    if kpt.ndim != 2 or kpt.shape[0] < 17 or kpt.shape[1] < 2:
        return None
    return (kpt[11] + kpt[12]) * 0.5


def is_sitting(kpt):
    if kpt is None:
        return False
    kpt = np.asarray(kpt)
    if kpt.ndim != 2 or kpt.shape[0] < 17 or kpt.shape[1] < 2:
        return False

    hip_y = (kpt[11, 1] + kpt[12, 1]) * 0.5
    knee_y = (kpt[13, 1] + kpt[14, 1]) * 0.5
    ankle_y = (kpt[15, 1] + kpt[16, 1]) * 0.5
    shoulder_y = (kpt[5, 1] + kpt[6, 1]) * 0.5

    # hip≈knee, 발목은 hip 아래, 상체는 완전 누움 아님
    return (
        abs(hip_y - knee_y) < 40 and
        ankle_y > hip_y + 30 and
        abs(shoulder_y - hip_y) > 60
    )


def total_path_len(points: list) -> float:
    if len(points) < 2:
        return 0.0
    s = 0.0
    for i in range(1, len(points)):
        s += float(np.linalg.norm(points[i] - points[i - 1]))
    return s


def wandering_metrics(points: list):
    """returns: path_len, net_disp, turns"""
    if len(points) < 3:
        return 0.0, 0.0, 0

    path_len = 0.0
    dxs, dys = [], []
    for i in range(1, len(points)):
        v = points[i] - points[i - 1]
        path_len += float(np.linalg.norm(v))
        dxs.append(float(v[0]))
        dys.append(float(v[1]))

    net_disp = float(np.linalg.norm(points[-1] - points[0]))

    def count_turns(arr):
        turns = 0
        prev = 0
        for x in arr:
            s = 1 if x > 1e-3 else (-1 if x < -1e-3 else 0)
            if prev != 0 and s != 0 and s != prev:
                turns += 1
            if s != 0:
                prev = s
        return turns

    turns = count_turns(dxs) + count_turns(dys)
    return path_len, net_disp, turns


POSE_EDGES = [
    (0, 1), (0, 2),
    (1, 3), (2, 4),
    (5, 6),
    (5, 7), (7, 9),
    (6, 8), (8, 10),
    (5, 11), (6, 12),
    (11, 12),
    (11, 13), (13, 15),
    (12, 14), (14, 16),
]


def draw_skeleton(canvas_bgr, kpt_xy, conf=None, min_kpt_conf=0.15, thickness=2, radius=3):
    h, w = canvas_bgr.shape[:2]

    def ok(i):
        if conf is None:
            return True
        return float(conf[i]) >= float(min_kpt_conf)

    for a, b in POSE_EDGES:
        if ok(a) and ok(b):
            ax, ay = int(kpt_xy[a, 0]), int(kpt_xy[a, 1])
            bx, by = int(kpt_xy[b, 0]), int(kpt_xy[b, 1])
            if 0 <= ax < w and 0 <= ay < h and 0 <= bx < w and 0 <= by < h:
                cv2.line(canvas_bgr, (ax, ay), (bx, by), (255, 255, 255), thickness)

    for i in range(17):
        if ok(i):
            x, y = int(kpt_xy[i, 0]), int(kpt_xy[i, 1])
            if 0 <= x < w and 0 <= y < h:
                cv2.circle(canvas_bgr, (x, y), radius, (255, 255, 255), -1)

    return canvas_bgr


def blur_background(frame_bgr, ksize=31):
    k = int(ksize)
    if k % 2 == 0:
        k += 1
    return cv2.GaussianBlur(frame_bgr, (k, k), 0)


def mosaic_background(frame_bgr, block=16):
    h, w = frame_bgr.shape[:2]
    b = max(2, int(block))
    small = cv2.resize(frame_bgr, (max(1, w // b), max(1, h // b)), interpolation=cv2.INTER_LINEAR)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST)


def post_backend_event(event_type: str, confidence: float, message: str, meta: dict | None = None):
    payload = {
        "device_id": DEVICE_ID,
        "subject_id": SUBJECT_ID,
        "event_type": event_type,
        "confidence": float(confidence),
        "occurred_at": datetime.now(KST).isoformat(),
        "message": message,
        "meta": meta or {},
    }

    try:
        with httpx.Client(timeout=5.0) as client:
            response = client.post(
                f"{BACKEND_URL}/api/ai/events",
                json=payload,
                headers={"X-AI-KEY": AI_SHARED_KEY},
            )
            response.raise_for_status()
        print(f"[POST] {event_type} sent to backend")
    except Exception as error:
        print(f"[POST][ERROR] {event_type}: {error}")


def main():
    parser = argparse.ArgumentParser()

    parser.add_argument("--cam", type=int, default=0)
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument("--fps", type=float, default=30.0)

    parser.add_argument("--model", type=str, default="best_model.pth")
    parser.add_argument("--pose", type=str, default="yolov8n-pose.pt")
    parser.add_argument("--device", type=str, default="")

    parser.add_argument("--win", type=int, default=120)
    parser.add_argument("--stride", type=int, default=10)
    parser.add_argument("--prob_th", type=float, default=0.90)
    parser.add_argument("--suspect_th", type=float, default=0.50)
    parser.add_argument("--consecutive_k", type=int, default=2)

    parser.add_argument("--hold_fall_sec", type=float, default=2.5)
    parser.add_argument("--check_upright_sec", type=float, default=2.0)
    parser.add_argument("--low_upright_th", type=float, default=0.20)
    parser.add_argument("--low_upright_ratio", type=float, default=0.70)

    # 낙상 쿨다운 (재탐지 방지)
    parser.add_argument("--cooldown_sec", type=float, default=5.0)

    # 배경 표시 모드
    parser.add_argument(
        "--draw_mode",
        type=str,
        default="mosaic_bg",
        choices=["blur_bg", "mosaic_bg", "overlay", "skeleton"]
    )
    parser.add_argument("--blur_ksize", type=int, default=31)
    parser.add_argument("--mosaic_block", type=int, default=28)

    parser.add_argument("--display_w", type=int, default=960)
    parser.add_argument("--display_h", type=int, default=540)

    parser.add_argument("--font", type=str, default=r"C:\Windows\Fonts\malgun.ttf")
    parser.add_argument("--font_size", type=int, default=22)

    parser.add_argument("--pose_every", type=int, default=1)
    parser.add_argument("--use_half", action="store_true")

    parser.add_argument("--min_kpt_conf", type=float, default=0.15)
    parser.add_argument("--thickness", type=int, default=2)
    parser.add_argument("--radius", type=int, default=3)

    # ===== 무활동(inactivity) =====
    parser.add_argument("--inactive_sec", type=float, default=10.0)
    parser.add_argument("--inactive_move_th", type=float, default=12.0)  # 640스케일 기준 총 이동량

    # ===== 배회(wandering) =====
    parser.add_argument("--wander_sec", type=float, default=12.0)
    parser.add_argument("--wander_path_th", type=float, default=120.0)
    parser.add_argument("--wander_net_ratio_th", type=float, default=0.30)
    parser.add_argument("--wander_turns_th", type=int, default=12)
    parser.add_argument("--wander_consecutive_k", type=int, default=3)

    # ===== 앉기/일어서기 전환 차단 =====
    parser.add_argument("--sitstand_hip_delta_th", type=float, default=55.0)
    parser.add_argument("--sitstand_block_sec", type=float, default=1.5)

    args = parser.parse_args()

    if not os.path.exists(args.model):
        raise FileNotFoundError(args.model)

    device = args.device.strip()
    if device == "":
        device = "cuda" if torch.cuda.is_available() else "cpu"

    fall_model = CNN1D_Model(input_dim=68).to(device)
    try:
        sd = torch.load(args.model, map_location=device, weights_only=True)
    except TypeError:
        sd = torch.load(args.model, map_location=device)
    fall_model.load_state_dict(sd)
    fall_model.eval()

    if args.use_half and device.startswith("cuda"):
        fall_model.half()

    pose_model = YOLO(args.pose)

    print(f"[OK] fall model: {os.path.abspath(args.model)}")
    print(f"[OK] pose model: {args.pose}")
    print(f"[INFO] device={device} draw_mode={args.draw_mode} mosaic_block={args.mosaic_block}")

    cap = cv2.VideoCapture(args.cam)
    if not cap.isOpened():
        raise RuntimeError(f"웹캠을 열 수 없습니다: cam={args.cam}")

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, float(args.width))
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, float(args.height))

    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    cam_fps = cap.get(cv2.CAP_PROP_FPS)
    if cam_fps is None or cam_fps <= 0:
        cam_fps = args.fps

    font = get_korean_font(args.font, args.font_size)

    WIN = args.win
    STRIDE = args.stride

    x34_buf = deque(maxlen=WIN)
    upright_recent = deque(maxlen=int(args.check_upright_sec * cam_fps) + 5)
    center_recent = deque(maxlen=int(max(args.inactive_sec, args.wander_sec) * cam_fps) + 10)

    frame_idx = 0

    last_prob = 0.0
    상태 = "정상"
    설명 = "정상 상태"

    candidate_run = 0
    event_active = False
    event_peak_prob = 0.0
    event_start_frame = None
    candidate_start_frame = None

    cooldown_until_frame = -1

    last_kpt_640 = None
    last_kpt_px = None
    last_kpt_conf = None
    last_upright = None

    # 앉기/일어서기 전환 감지용
    last_hip_y = None
    block_fall_until_frame = -1

    # 배회 연속 판정용
    wander_run = 0

    def fr_to_sec(fr):
        return fr / cam_fps

    def in_cooldown():
        return frame_idx <= cooldown_until_frame

    def start_cooldown():
        nonlocal cooldown_until_frame
        cooldown_until_frame = frame_idx + int(args.cooldown_sec * cam_fps)

    def reset_event_state():
        nonlocal candidate_run, event_active, candidate_start_frame
        nonlocal event_peak_prob, event_start_frame
        candidate_run = 0
        event_active = False
        candidate_start_frame = None
        event_peak_prob = 0.0
        event_start_frame = None

    def finalize_fall_now(reason: str):
        nonlocal 상태, 설명
        상태 = "낙상"
        설명 = f"낙상 확정: {reason}"
        print(f"[EVENT] FALL | {reason}")
        post_backend_event("FALL", last_prob, f"Fall detected: {reason}", {"source": "model"})
        start_cooldown()
        reset_event_state()

    def block_fall_for(sec: float):
        nonlocal block_fall_until_frame
        block_fall_until_frame = frame_idx + int(sec * cam_fps)

    def fall_blocked():
        return frame_idx <= block_fall_until_frame

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break

            frame_idx += 1

            # 1) 포즈 추정
            do_pose = (frame_idx % max(1, args.pose_every) == 0)
            if do_pose:
                results = pose_model(frame, verbose=False)

                kpt_px = None
                kpt_640 = None
                kpt_conf = None

                if len(results) > 0 and results[0].keypoints is not None:
                    kpt_obj = results[0].keypoints
                    if kpt_obj.xy is not None and kpt_obj.xy.shape[0] > 0:
                        kpt_px = kpt_obj.xy[0].detach().cpu().numpy().astype(np.float32)
                        kpt_640 = scale_kpt_to_640(kpt_px, src_w, src_h)

                        if getattr(kpt_obj, "conf", None) is not None and kpt_obj.conf is not None:
                            if kpt_obj.conf.shape[0] > 0:
                                kpt_conf = kpt_obj.conf[0].detach().cpu().numpy().astype(np.float32)

                if kpt_640 is not None:
                    last_kpt_640 = kpt_640
                    last_kpt_px = kpt_px
                    last_kpt_conf = kpt_conf
                    last_upright = upright_score_frame(kpt_640)

                    # ✅ 앉기/일어서기 전환 감지 (hip_y 급변)
                    hip_y = hip_y_from_kpt(kpt_640)
                    if hip_y is not None and last_hip_y is not None:
                        # 전환 차단은 "앉아있을 때/앉는 중"에만 걸기 (포즈 노이즈로 계속 차단되는 것 방지)
                        if abs(hip_y - last_hip_y) > float(args.sitstand_hip_delta_th):
                            if is_sitting(kpt_640):  # ← 이 한 줄이 핵심
                                block_fall_for(float(args.sitstand_block_sec))
                                reset_event_state()
                    last_hip_y = hip_y

            # 2) 버퍼 업데이트
            if last_kpt_640 is not None:
                x34_buf.append(last_kpt_640.reshape(34))
                if last_upright is not None:
                    upright_recent.append(last_upright)

                c = get_center_640(last_kpt_640)
                if c is not None:
                    center_recent.append(c)

            # 3) 쿨다운이면 낙상 유지 표시
            if in_cooldown():
                remaining = max(0, cooldown_until_frame - frame_idx) / cam_fps
                상태 = "낙상(유지)"
                설명 = f"재탐지 대기: {remaining:.1f}s"
            else:
                # prob는 "윈도우 채움 + stride 타이밍"일 때만 계산
                if len(x34_buf) == WIN and (frame_idx % STRIDE == 0) and (last_kpt_640 is not None):
                    feat = build_feat_from_buf(x34_buf)
                    xt = torch.from_numpy(feat).unsqueeze(0).to(device)
                    if args.use_half and device.startswith("cuda"):
                        xt = xt.half()

                    with torch.no_grad():
                        prob = float(torch.sigmoid(fall_model(xt)).item())

                    last_prob = prob  # 디버그 출력용

                    # ✅ 앉기/일어서기 전환 구간이면 낙상 판정 차단
                    if fall_blocked():
                        reset_event_state()
                        상태 = "정상"
                        설명 = "앉기/일어서기 전환(낙상 차단)"
                    else:
                        # ✅ 앉아있으면 낙상 후보 제외
                        if is_sitting(last_kpt_640):
                            reset_event_state()
                            상태 = "무활동"
                            설명 = "앉아있음(낙상 제외)"
                        else:
                            # 4) 낙상 후보 카운트
                            # upright 점수: 1에 가까울수록 서있음, 0에 가까울수록 누움
                            upright_now = last_upright if last_upright is not None else 1.0

                            # ✅ 후보용 upright 임계값(덜 엄격): 0.55~0.65 사이 추천
                            cand_upright_th = 0.68

                            # 후보는 "확률 높음 + 어느 정도 기울어짐"이면 시작
                            if prob >= args.prob_th:
                                candidate_run += 1
                                if candidate_start_frame is None:
                                    candidate_start_frame = frame_idx
                            else:
                                candidate_run = 0
                                candidate_start_frame = None

                            # 5) 후보 시작
                            if (not event_active) and (candidate_run >= args.consecutive_k):
                                event_active = True
                                event_peak_prob = prob
                                event_start_frame = frame_idx - WIN + 1
                                상태 = "낙상 후보"
                                설명 = "후보 시작"

                            # 6) 후보 진행/확정
                            if event_active:
                                if prob > event_peak_prob:
                                    event_peak_prob = prob

                                if candidate_start_frame is not None:
                                    held_sec = (frame_idx - candidate_start_frame) / cam_fps
                                    if held_sec >= args.hold_fall_sec:
                                        finalize_fall_now(reason=f"후보 지속 {held_sec:.2f}s >= {args.hold_fall_sec:.2f}s")
                                        continue

                                if len(upright_recent) >= int(args.check_upright_sec * cam_fps * 0.6):
                                    low_cnt = sum(1 for s in upright_recent if s < args.low_upright_th)
                                    low_ratio = low_cnt / max(1, len(upright_recent))
                                    if low_ratio >= args.low_upright_ratio:
                                        finalize_fall_now(reason=f"눕는자세 지속(low_ratio={low_ratio:.2f})")
                                        continue

                                상태 = "낙상 후보"
                                설명 = "후보 진행중"
                            else:
                                # 이벤트가 아니면 정상/주의
                                if prob >= args.suspect_th:
                                    상태 = "주의"
                                    설명 = "움직임 변화 큼(의심)"
                                else:
                                    상태 = "정상"
                                    설명 = "정상 상태"

                                # ===== 무활동/배회 판정 (낙상 관련 상태가 아닐 때만) =====
                            if (상태 in ["주의"]) and (len(center_recent) >= 5):

                                # ✅ 낙상 우선: 낙상 확률이 조금이라도 높으면 무활동/배회로 덮어쓰지 않음
                                # (손들기/서있기 오탐 때문에 suspect_th를 올려두면 더 좋음)
                                if last_prob >= (args.suspect_th * 0.9):
                                    pass
                                else:
                                    # 1) 무활동: "더 오래" + "더 엄격한 이동량"으로 덜 민감하게
                                    in_len = int((args.inactive_sec * 1.5) * cam_fps)  # ★ 1.5배 더 오래 관찰
                                    if len(center_recent) >= max(5, in_len):
                                        seg_in = list(center_recent)[-in_len:]
                                        move_sum = total_path_len(seg_in)

                                        # ★ 임계값을 더 낮게(덜 민감): 기본값의 0.7배로 사용
                                        inactive_th = args.inactive_move_th * 0.7

                                        if move_sum < inactive_th:
                                            상태 = "무활동"
                                            설명 = f"{(args.inactive_sec*1.5):.0f}s 이동량 {move_sum:.1f} < {inactive_th:.1f}"

                                    # 2) 배회: 무활동이 아니면 배회 체크(기존대로)
                                    if 상태 != "무활동":
                                        wa_len = int(args.wander_sec * cam_fps)
                                        if len(center_recent) >= max(8, wa_len):
                                            seg_wa = list(center_recent)[-wa_len:]
                                            path_len, net_disp, turns = wandering_metrics(seg_wa)
                                            ratio = net_disp / (path_len + 1e-6)

                                            cond_wander = (
                                                (path_len >= args.wander_path_th) and
                                                (ratio <= args.wander_net_ratio_th) and
                                                (turns >= args.wander_turns_th)
                                            )

                                            if cond_wander:
                                                wander_run += 1
                                            else:
                                                wander_run = 0

                                            if wander_run >= args.wander_consecutive_k:
                                                상태 = "배회"
                                                설명 = f"path={path_len:.1f} net={net_disp:.1f} ratio={ratio:.2f} turns={turns}"

            # 7) 표시용 프레임 만들기
            if args.draw_mode == "overlay":
                disp = frame.copy()
            elif args.draw_mode == "skeleton":
                disp = np.zeros_like(frame)
            elif args.draw_mode == "blur_bg":
                disp = blur_background(frame, ksize=args.blur_ksize)
            else:  # mosaic_bg
                disp = mosaic_background(frame, block=args.mosaic_block)

            if last_kpt_px is not None:
                disp = draw_skeleton(
                    disp,
                    last_kpt_px,
                    conf=last_kpt_conf,
                    min_kpt_conf=args.min_kpt_conf,
                    thickness=args.thickness,
                    radius=args.radius
                )

            disp = cv2.resize(disp, (args.display_w, args.display_h))

            low_ratio_dbg = "-"
            if len(upright_recent) > 0:
                low_cnt = sum(1 for s in upright_recent if s < args.low_upright_th)
                low_ratio_dbg = f"{low_cnt / max(1, len(upright_recent)):.2f}"

            ev_text = "-"
            if event_start_frame is not None:
                ev_text = f"{fr_to_sec(event_start_frame):.2f} ~ {fr_to_sec(frame_idx):.2f}초"

            # 이동량 디버그
            move_dbg = "-"
            in_len_dbg = int(args.inactive_sec * cam_fps)
            if len(center_recent) >= max(5, in_len_dbg):
                seg_in_dbg = list(center_recent)[-in_len_dbg:]
                move_dbg = f"{total_path_len(seg_in_dbg):.1f}"

            lines = [
                f"낙상확률: {last_prob:.3f} (임계값={args.prob_th})",
                f"상태: {상태}",
                f"설명: {설명}",
                f"이벤트구간: {ev_text}",
                f"눕는비율(최근): {low_ratio_dbg}",
                f"이동합(최근{args.inactive_sec:.0f}s): {move_dbg}",
                f"버퍼: {len(x34_buf)}/{WIN} stride={STRIDE}",
                f"쿨다운(초): {max(0, cooldown_until_frame - frame_idx)/cam_fps:.1f}" if in_cooldown() else "",
                "종료: q",
            ]
            lines = [l for l in lines if l != ""]
            disp = put_korean_lines_bgr(disp, lines, font, x=20, y=20, dy=30)

            cv2.imshow("CAM Privacy Skeleton", disp)

            key = cv2.waitKey(1) & 0xFF
            if key == ord("q"):
                break

    finally:
        cap.release()
        cv2.destroyAllWindows()

    print("[DONE]")


if __name__ == "__main__":
    main()


def run_inference_loop(emit_event=None, should_stop=None, cam_index: int | None = None):
    base_dir = os.path.dirname(os.path.abspath(__file__))
    model_path = os.path.join(base_dir, "best_model.pth")
    pose_path = os.path.join(base_dir, "yolov8n-pose.pt")
    resolved_cam_index = cam_index if cam_index is not None else int(os.getenv("CAM_INDEX", "0"))
    width = int(os.getenv("CAM_WIDTH", "1280"))
    height = int(os.getenv("CAM_HEIGHT", "720"))
    fallback_fps = float(os.getenv("CAM_FPS", "30"))
    window_name = "AI Service Camera"
    headless_mode = os.getenv("AI_HEADLESS", "1" if os.getenv("AI_SERVICE_MODE") == "1" else "0") == "1"

    if not os.path.exists(model_path):
        raise FileNotFoundError(model_path)
    if not os.path.exists(pose_path):
        raise FileNotFoundError(pose_path)

    device = "cuda" if torch.cuda.is_available() else "cpu"

    fall_model = CNN1D_Model(input_dim=68).to(device)
    try:
        state_dict = torch.load(model_path, map_location=device, weights_only=True)
    except TypeError:
        state_dict = torch.load(model_path, map_location=device)
    fall_model.load_state_dict(state_dict)
    fall_model.eval()

    pose_model = YOLO(pose_path)

    cap = cv2.VideoCapture(resolved_cam_index)
    if not cap.isOpened():
        raise RuntimeError(f"Unable to open webcam: cam={resolved_cam_index}")

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, float(width))
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, float(height))

    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or width
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or height
    cam_fps = cap.get(cv2.CAP_PROP_FPS)
    if not cam_fps or cam_fps <= 0:
        cam_fps = fallback_fps

    win = 120
    stride = 10
    fall_prob_threshold = 0.9
    fall_suspect_threshold = 0.5
    fall_consecutive_required = 2
    low_upright_threshold = 0.2
    low_upright_ratio_threshold = 0.7
    check_upright_sec = 2.0
    hold_fall_sec = 2.5
    fall_cooldown_sec = 5.0
    inactive_sec = 10.0
    inactive_move_threshold = 12.0
    wander_sec = 12.0
    wander_path_threshold = 120.0
    wander_net_ratio_threshold = 0.3
    wander_turns_threshold = 12
    wander_consecutive_required = 3
    secondary_cooldown_sec = 15.0
    debug_pose_conf_threshold = float(os.getenv("POSE_DEBUG_CONF", "0.05"))

    x34_buf = deque(maxlen=win)
    upright_recent = deque(maxlen=int(check_upright_sec * cam_fps) + 5)
    center_recent = deque(maxlen=int(max(inactive_sec * 1.5, wander_sec) * cam_fps) + 10)

    last_kpt_640 = None
    last_kpt_px = None
    last_kpt_conf = None
    last_upright = None
    last_prob = 0.0
    last_pose_detected = False
    last_pose_count = 0
    frame_idx = 0
    candidate_run = 0
    candidate_start_frame = None
    wander_run = 0
    status_text = "NORMAL"
    detail_text = "Monitoring"
    last_emitted_at = {"FALL": 0.0, "WANDER": 0.0, "INACTIVE": 0.0}
    last_emitted_signature = {"FALL": None, "WANDER": None, "INACTIVE": None}

    def now_seconds():
      return frame_idx / cam_fps

    def can_emit(event_type: str, cooldown_sec: float, signature: str | None = None):
        elapsed = now_seconds() - last_emitted_at[event_type]
        if elapsed < cooldown_sec:
            return False
        if signature and last_emitted_signature[event_type] == signature and elapsed < cooldown_sec * 2:
            return False
        last_emitted_at[event_type] = now_seconds()
        last_emitted_signature[event_type] = signature
        return True

    def publish(event_type: str, confidence: float, message: str, meta: dict):
        print(f"[EVENT] {event_type} | {message}")
        if emit_event:
            emit_event(event_type, round(float(confidence), 4), message, meta)

    try:
        while True:
            if should_stop and should_stop():
                break

            ok, frame = cap.read()
            if not ok:
                break

            frame_idx += 1
            display = mosaic_background(frame, block=28)
            results = pose_model(frame, verbose=False)

            kpt_px = None
            kpt_640 = None
            kpt_conf = None

            if len(results) > 0 and results[0].keypoints is not None:
                kpt_obj = results[0].keypoints
                if kpt_obj.xy is not None and kpt_obj.xy.shape[0] > 0:
                    last_pose_detected = True
                    last_pose_count = int(kpt_obj.xy.shape[0])
                    kpt_px = kpt_obj.xy[0].detach().cpu().numpy().astype(np.float32)
                    kpt_640 = scale_kpt_to_640(kpt_px, src_w, src_h)
                    if getattr(kpt_obj, "conf", None) is not None and kpt_obj.conf is not None and kpt_obj.conf.shape[0] > 0:
                        kpt_conf = kpt_obj.conf[0].detach().cpu().numpy().astype(np.float32)
                else:
                    last_pose_detected = False
                    last_pose_count = 0
            else:
                last_pose_detected = False
                last_pose_count = 0

            if kpt_640 is not None:
                last_kpt_640 = kpt_640
                last_kpt_px = kpt_px
                last_kpt_conf = kpt_conf
                last_upright = upright_score_frame(kpt_640)
                x34_buf.append(kpt_640.reshape(34))
                upright_recent.append(last_upright)
                center = get_center_640(kpt_640)
                if center is not None:
                    center_recent.append(center)

            if last_kpt_px is not None:
                display = draw_skeleton(
                    display,
                    last_kpt_px,
                    conf=last_kpt_conf,
                    min_kpt_conf=debug_pose_conf_threshold,
                    thickness=2,
                    radius=3,
                )

            if len(x34_buf) == win and frame_idx % stride == 0 and last_kpt_640 is not None:
                features = build_feat_from_buf(x34_buf)
                tensor = torch.from_numpy(features).unsqueeze(0).to(device)
                with torch.no_grad():
                    last_prob = float(torch.sigmoid(fall_model(tensor)).item())

                if is_sitting(last_kpt_640):
                    candidate_run = 0
                    candidate_start_frame = None
                    status_text = "INACTIVE"
                    detail_text = "Sitting posture"
                else:
                    if last_prob >= fall_prob_threshold:
                        candidate_run += 1
                        if candidate_start_frame is None:
                            candidate_start_frame = frame_idx
                    else:
                        candidate_run = 0
                        candidate_start_frame = None

                    low_ratio = 0.0
                    if upright_recent:
                        low_ratio = sum(1 for value in upright_recent if value < low_upright_threshold) / len(upright_recent)

                    fall_confirmed = False
                    fall_reason = ""
                    held_sec = 0.0

                    if candidate_run >= fall_consecutive_required and candidate_start_frame is not None:
                        held_sec = (frame_idx - candidate_start_frame) / cam_fps
                        if held_sec >= hold_fall_sec:
                            fall_confirmed = True
                            fall_reason = f"prob sustained {held_sec:.2f}s"

                    if not fall_confirmed and low_ratio >= low_upright_ratio_threshold and len(upright_recent) >= int(check_upright_sec * cam_fps * 0.6):
                        fall_confirmed = True
                        fall_reason = f"low upright ratio {low_ratio:.2f}"

                    if fall_confirmed and can_emit("FALL", fall_cooldown_sec, signature=fall_reason):
                        status_text = "FALL"
                        detail_text = fall_reason
                        publish(
                            "FALL",
                            last_prob,
                            f"Fall detected ({fall_reason})",
                            {
                                "source": "model",
                                "fall_probability": last_prob,
                                "low_upright_ratio": round(low_ratio, 4),
                                "held_seconds": round(held_sec, 3),
                            },
                        )
                        candidate_run = 0
                        candidate_start_frame = None
                    elif last_prob >= fall_suspect_threshold:
                        status_text = "WARNING"
                        detail_text = f"fall_prob={last_prob:.3f}"
                    else:
                        status_text = "NORMAL"
                        detail_text = "Monitoring"

                    inactive_window = int(inactive_sec * 1.5 * cam_fps)
                    if len(center_recent) >= max(5, inactive_window) and last_prob < (fall_suspect_threshold * 0.9):
                        inactive_points = list(center_recent)[-inactive_window:]
                        move_sum = total_path_len(inactive_points)
                        inactive_threshold = inactive_move_threshold * 0.7
                        if move_sum < inactive_threshold:
                            signature = f"{int(move_sum)}:{len(inactive_points)}"
                            status_text = "INACTIVE"
                            detail_text = f"move={move_sum:.1f}"
                            if can_emit("INACTIVE", secondary_cooldown_sec, signature=signature):
                                publish(
                                    "INACTIVE",
                                    max(0.8, 1 - (move_sum / max(inactive_threshold, 1))),
                                    f"Inactivity detected (move {move_sum:.1f})",
                                    {
                                        "source": "model",
                                        "move_sum": round(move_sum, 3),
                                        "threshold": round(inactive_threshold, 3),
                                        "window_seconds": inactive_sec * 1.5,
                                    },
                                )
                        else:
                            wander_window = int(wander_sec * cam_fps)
                            if len(center_recent) >= max(8, wander_window):
                                wander_points = list(center_recent)[-wander_window:]
                                path_len, net_disp, turns = wandering_metrics(wander_points)
                                ratio = net_disp / (path_len + 1e-6)
                                if (
                                    path_len >= wander_path_threshold
                                    and ratio <= wander_net_ratio_threshold
                                    and turns >= wander_turns_threshold
                                ):
                                    wander_run += 1
                                else:
                                    wander_run = 0

                                if wander_run >= wander_consecutive_required:
                                    signature = f"{int(path_len)}:{int(turns)}"
                                    status_text = "WANDER"
                                    detail_text = f"path={path_len:.1f}, turns={turns}"
                                    if can_emit("WANDER", secondary_cooldown_sec, signature=signature):
                                        publish(
                                            "WANDER",
                                            min(0.99, 0.8 + min(0.19, turns / 100)),
                                            f"Wandering detected (path {path_len:.1f}, turns {turns})",
                                            {
                                                "source": "model",
                                                "path_len": round(path_len, 3),
                                                "net_disp": round(net_disp, 3),
                                                "ratio": round(ratio, 4),
                                                "turns": turns,
                                                "window_seconds": wander_sec,
                                            },
                                        )

            if not headless_mode:
                lines = [
                    f"status: {status_text}",
                    f"detail: {detail_text}",
                    f"fall_prob: {last_prob:.3f}",
                    f"pose: {'detected' if last_pose_detected else 'none'} ({last_pose_count})",
                    f"buffer: {len(x34_buf)}/{win}",
                    "manual test: F/W/I",
                    "quit: q",
                ]

                y = 30
                for text in lines:
                    cv2.putText(display, text, (20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2, cv2.LINE_AA)
                    y += 32

                cv2.imshow(window_name, display)
                key = cv2.waitKey(1) & 0xFF
                if key in (ord("q"), ord("Q")):
                    break
                if key in (ord("f"), ord("F")) and emit_event:
                    publish("FALL", 0.98, "Manual debug FALL", {"source": "manual-debug"})
                elif key in (ord("w"), ord("W")) and emit_event:
                    publish("WANDER", 0.92, "Manual debug WANDER", {"source": "manual-debug"})
                elif key in (ord("i"), ord("I")) and emit_event:
                    publish("INACTIVE", 0.90, "Manual debug INACTIVE", {"source": "manual-debug"})
    finally:
        cap.release()
        cv2.destroyAllWindows()
