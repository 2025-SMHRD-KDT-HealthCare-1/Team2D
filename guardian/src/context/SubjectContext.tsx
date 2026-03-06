import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getSubjects } from '../services/guardianApi';
import type { SubjectModel } from '../models/guardian';

const SELECTED_SUBJECT_STORAGE_KEY = 'selectedSubjectId';

interface SubjectContextValue {
  subjects: SubjectModel[];
  selectedSubjectId: string;
  selectedSubject: SubjectModel | null;
  isLoading: boolean;
  error: string;
  refreshSubjects: (preferredId?: string) => Promise<void>;
  selectSubject: (subjectId: string) => void;
}

const SubjectContext = createContext<SubjectContextValue | null>(null);

export function SubjectProvider({ children }: { children: React.ReactNode }) {
  const [subjects, setSubjects] = useState<SubjectModel[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const selectSubject = (subjectId: string) => {
    setSelectedSubjectId(subjectId);
    if (subjectId) {
      window.localStorage.setItem(SELECTED_SUBJECT_STORAGE_KEY, subjectId);
    }
  };

  const refreshSubjects = async (preferredId?: string) => {
    setIsLoading(true);
    setError('');
    try {
      const response = await getSubjects();
      const nextSubjects = response.items;
      setSubjects(nextSubjects);

      const storedId = window.localStorage.getItem(SELECTED_SUBJECT_STORAGE_KEY) || '';
      const candidateId = preferredId || selectedSubjectId || storedId || nextSubjects[0]?.subject_id || '';
      const resolvedId = nextSubjects.some((item) => item.subject_id === candidateId)
        ? candidateId
        : nextSubjects[0]?.subject_id || '';

      setSelectedSubjectId(resolvedId);
      if (resolvedId) {
        window.localStorage.setItem(SELECTED_SUBJECT_STORAGE_KEY, resolvedId);
      } else {
        window.localStorage.removeItem(SELECTED_SUBJECT_STORAGE_KEY);
      }
    } catch (err) {
      setSubjects([]);
      setSelectedSubjectId('');
      setError(err instanceof Error ? err.message : '대상자 목록을 불러오지 못했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refreshSubjects();
  }, []);

  useEffect(() => {
    if (selectedSubjectId) {
      window.localStorage.setItem(SELECTED_SUBJECT_STORAGE_KEY, selectedSubjectId);
    }
  }, [selectedSubjectId]);

  const value = useMemo<SubjectContextValue>(() => {
    const selectedSubject = subjects.find((item) => item.subject_id === selectedSubjectId) || null;
    return {
      subjects,
      selectedSubjectId,
      selectedSubject,
      isLoading,
      error,
      refreshSubjects,
      selectSubject,
    };
  }, [subjects, selectedSubjectId, isLoading, error]);

  return <SubjectContext.Provider value={value}>{children}</SubjectContext.Provider>;
}

export function useSubjectContext(): SubjectContextValue {
  const context = useContext(SubjectContext);
  if (!context) {
    throw new Error('useSubjectContext must be used within SubjectProvider');
  }
  return context;
}
