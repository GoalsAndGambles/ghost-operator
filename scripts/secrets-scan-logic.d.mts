export function decideSecretsScan(input: {
  installed: boolean;
  exitCodes: Array<number | null>;
  render: string | undefined;
}): { code: 0 | 1; message: string };
