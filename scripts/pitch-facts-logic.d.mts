export interface TextFile { name: string; text: string }
export interface PathFile { path: string; text: string }

export interface FactsInputs {
  requirementsMd: string;
  tasksMd: string;
  readmeMd: string;
  scamTacticsMd: string;
  steering: TextFile[];
  hooks: TextFile[];
  agents: TextFile[];
  mcpSource: string;
  testFiles: PathFile[];
  bugfixes: { dir: string; text: string }[];
  ownerSource: string;
  packageJson: string;
  evalResults: unknown;
}

export interface ProblemNumber { value: string; what: string; sources: string[]; doc: string }

export interface PitchFacts {
  generatedBy: string;
  problem: ProblemNumber[];
  kiro: {
    requirements: { count: number; ears: { id: string; text: string } };
    tasks: { done: number; total: number; subDone: number; subTotal: number };
    steering: { count: number; files: { name: string; inclusion: string }[]; excerpt: { file: string; text: string } };
    hooks: { ideCount: number; agentHookCount: number; excerpt: { file: string; lines: string[] } };
    agents: { name: string; description: string }[];
    mcpTools: string[];
    tests: { testFiles: number; propertyAsserts: number };
    bugfixSpecs: number;
    propertyCaught: { dir: string; title: string; test: string; file: string } | null;
  };
  notDone: { notOnRealPhone: string[]; notBuilt: string[]; noRealCall: string | null; next: string };
  desk: { tabs: string[] };
  github: string;
  eval: unknown;
}

export const PROBLEM_CLAIMS: readonly { doc: string; key: string; re: RegExp; what: string; sources: readonly string[] }[];
export const EARS_PICK: { requirement: number; criterion: number };
export const STEERING_PICK: { file: string; rule: number };
export const HOOK_PICK: string;
export function buildFacts(inputs: FactsInputs): PitchFacts;
