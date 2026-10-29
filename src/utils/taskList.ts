import { Task } from '../types';

// Stable sorting retains the dorm's order within a priority and never changes rosters.
export function taskPriority(task: Task, memberId?: string): number {
  const current = task.rosters[task.currentRosterIndex] || task.rosters[0];
  if (task.status === 'PENDING_CLEAN') return current?.memberId === memberId ? 0 : 2;
  if (task.status === 'VOTING') {
    const poll = task.activePoll;
    const eligible = !poll?.eligibleMemberIds || poll.eligibleMemberIds.includes(memberId || '');
    return eligible && !poll?.votes.some(vote => vote.memberId === memberId) ? 1 : 3;
  }
  return 4;
}
