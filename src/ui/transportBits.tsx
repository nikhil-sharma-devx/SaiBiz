import React from 'react';
import { Chip } from './components';
import type { TripPayStatus } from '@/domain/transport';

const MAP: Record<TripPayStatus, { label: string; tone: 'green' | 'orange' | 'red' | 'blue' | 'gray' }> = {
  paid: { label: 'Paid', tone: 'green' }, partial: { label: 'Part paid', tone: 'orange' }, unpaid: { label: 'Unpaid', tone: 'orange' },
  overdue: { label: 'Overdue', tone: 'red' }, no_cost: { label: 'No cost', tone: 'gray' },
};
export const TripStatusChip = ({ status }: { status: TripPayStatus }) => <Chip label={MAP[status].label} tone={MAP[status].tone} />;
