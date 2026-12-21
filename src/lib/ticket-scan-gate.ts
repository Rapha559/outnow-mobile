/**
 * One admission request per explicitly armed camera cycle.
 *
 * React state updates are asynchronous; a burst of native callbacks can all
 * observe the same rendered state. Claim synchronously before any network
 * work, keep the gate closed on either outcome, and rearm only after the
 * operator chooses Scan next ticket. Old render callbacks cannot claim a
 * subsequent generation.
 */
export function createTicketScanGate() {
  let generation = 0;
  let phase: 'ready' | 'working' | 'result' = 'ready';

  return {
    tryBegin(capturedGeneration: number): boolean {
      if (capturedGeneration !== generation || phase !== 'ready') return false;
      phase = 'working';
      return true;
    },
    finish(capturedGeneration: number): void {
      if (capturedGeneration === generation && phase === 'working') phase = 'result';
    },
    rearm(capturedGeneration: number): number | null {
      if (capturedGeneration !== generation || phase !== 'result') return null;
      generation += 1;
      phase = 'ready';
      return generation;
    },
  };
}
