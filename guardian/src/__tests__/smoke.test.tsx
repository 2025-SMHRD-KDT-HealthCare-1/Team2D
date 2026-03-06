import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

function SmokeSample() {
  return <div>guardian-smoke</div>;
}

describe('guardian smoke', () => {
  it('renders test environment', () => {
    render(<SmokeSample />);
    expect(screen.getByText('guardian-smoke')).toBeTruthy();
  });
});
