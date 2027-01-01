export interface ScoreBand {
  band: string;
  range: string;
  interpretation: string;
}

export interface WorkflowStep {
  title: string;
  body: string;
}

export const scoreBands: ScoreBand[] = [
  {
    band: 'Readiness Band A',
    range: '< 215 ms',
    interpretation: 'High readiness. Keep intensity and protect consistency.',
  },
  {
    band: 'Readiness Band B',
    range: '215-250 ms',
    interpretation: 'Solid baseline. Focus on cleaner first-cue execution.',
  },
  {
    band: 'Readiness Band C',
    range: '251-290 ms',
    interpretation: 'Needs ramp-up. Run one benchmark plus two control drills.',
  },
  {
    band: 'Readiness Band D',
    range: '> 290 ms',
    interpretation: 'Recovery state. Prioritize timing and visual reset work.',
  },
];

export const workflowSteps: WorkflowStep[] = [
  {
    title: '1) Benchmark in 60 seconds',
    body: 'Capture reaction speed and accuracy under controlled timing so each session starts with an objective baseline.',
  },
  {
    title: '2) Train the limiting signal',
    body: 'Choose a drill that matches your weakest output: raw speed, peripheral read, or pressure decisions.',
  },
  {
    title: '3) Review and recalibrate',
    body: 'Use score trend and miss profile to decide whether to increase pace, reinforce control, or reset recovery.',
  },
];
