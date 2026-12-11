import { ValueTransformer } from 'typeorm';

/** MySQL DECIMAL comes back as a string; the module works in numbers (8-decimal crypto amounts fit a double). */
export const decimal: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v == null ? null : Number(v)),
};
