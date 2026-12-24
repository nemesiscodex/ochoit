export interface Filter {
  process(input: number): number;
}

export class OnePoleHighpass implements Filter {
  private readonly factor: number;
  private lastInput = 0;
  private lastOutput = 0;

  constructor(cutoffHz: number, sampleRate: number) {
    const rc = 1 / (2 * Math.PI * cutoffHz);
    this.factor = rc / (rc + 1 / sampleRate);
  }

  process(input: number) {
    this.lastOutput = this.factor * (this.lastOutput + input - this.lastInput);
    this.lastInput = input;
    return this.lastOutput;
  }
}

export class OnePoleLowpass implements Filter {
  private readonly factor: number;
  private output = 0;

  constructor(cutoffHz: number, sampleRate: number) {
    this.factor = 1 - Math.exp((-2 * Math.PI * Math.min(cutoffHz, sampleRate / 2)) / sampleRate);
  }

  process(input: number) {
    this.output += this.factor * (input - this.output);
    return this.output;
  }
}

export function runFilters(filters: readonly Filter[], input: number) {
  let value = input;

  for (let index = 0; index < filters.length; index += 1) {
    value = filters[index]!.process(value);
  }

  return value;
}
