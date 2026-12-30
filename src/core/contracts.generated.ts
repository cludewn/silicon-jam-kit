// Generated from schemas/ by pnpm generate:types. Do not edit.

export type Attribution =
  | {
      mode: "co-author";
      name: string;
      email: string;
    }
  | {
      mode: "native";
    }
  | {
      mode: "metadata-only";
    };
export type Feedback =
  | {
      schemaVersion: 1;
      /**
       * @minItems 1
       */
      contributors: [string, ...string[]];
      observations: LocalizedText;
      requests?: LocalizedText;
    }
  | {
      schemaVersion: 1;
      /**
       * @minItems 1
       */
      contributors: [string, ...string[]];
      unavailableReason: LocalizedText;
    };
export type Stage =
  | {
      id: string;
      timeLimitMinutes?: number;
      deadline?: string;
      after?: ("feedback" | "twist")[];
      type: "prototype" | "development" | "refinement" | "adaptation";
      objective?: LocalizedText;
    }
  | {
      id: string;
      timeLimitMinutes?: number;
      deadline?: string;
      after?: ("feedback" | "twist")[];
      type: "custom";
      objective: LocalizedText;
    };
export type Outcome =
  | {
      status: "accepted";
      pullRequest: number;
      commit: string;
    }
  | {
      status: "unchanged";
      commit: string;
      reason: LocalizedText;
    }
  | {
      status: "failed" | "withdrawn" | "disqualified";
      reason: LocalizedText;
    };

export interface Documents {
  agent: Agent;
  config: Config;
  feedback: Feedback;
  jam: Jam;
  judgment: Judgment;
  progress: Progress;
  submission: Submission;
  twist: Twist;
}
export interface Agent {
  schemaVersion: 1;
  id: string;
  name: string;
  attribution: Attribution;
  vendor?: string;
  url?: string;
  icon?: string;
}
export interface Config {
  schemaVersion: 1;
  name: string;
  people: {
    id: string;
    githubId?: number;
  }[];
  languages?: {
    default?: string;
    prompt?: string;
    chat?: string;
    git?: {
      commit?: string;
      pullRequest?: {
        title?: string;
        /**
         * @minItems 1
         */
        body?: [string, ...string[]];
      };
    };
    publication?: {
      primary?: string;
      translations?: string[];
    };
  };
}
export interface LocalizedText {
  sourceLanguage: string;
  values: {
    [k: string]: string;
  };
}
export interface Jam {
  schemaVersion: 1;
  id: string;
  kitVersion: string;
  rulesVersion: number;
  mode: "one-shot" | "autonomous" | "playtest" | "twist" | "custom";
  challenge: {
    title: LocalizedText;
    description: LocalizedText;
    constraints?: LocalizedText[];
  };
  languages: {
    default: string;
    prompt: string;
    chat: string;
    git: {
      commit: string;
      pullRequest: {
        title: string;
        /**
         * @minItems 1
         */
        body: [string, ...string[]];
      };
    };
    publication: {
      primary: string;
      translations: string[];
    };
  };
  /**
   * @minItems 1
   */
  agents: [AgentProfile, ...AgentProfile[]];
  /**
   * @minItems 1
   */
  stages: [Stage, ...Stage[]];
  /**
   * @minItems 1
   */
  entries: [Entry, ...Entry[]];
  judging: {
    /**
     * @minItems 1
     */
    judges: [string, ...string[]];
    weights: {
      theme: number;
      creativity: number;
      experience: number;
      execution: number;
    };
  };
}
export interface AgentProfile {
  id: string;
  name: string;
  attribution: Attribution;
  vendor?: string;
  url?: string;
  icon?: string;
}
export interface Entry {
  id: string;
  agentId: string;
  operatorId: string;
  model?: string;
  reasoningEffort?: string;
  executionNotes?: string;
  chatLanguage?: string;
}
export interface Judgment {
  schemaVersion: 1;
  entries: {
    [k: string]: {
      commit: string;
      scores: {
        theme: number;
        creativity: number;
        experience: number;
        execution: number;
      };
      overall: LocalizedText;
      strengths?: LocalizedText;
      weaknesses?: LocalizedText;
    };
  };
}
export interface Progress {
  schemaVersion: 1;
  stages: {
    [k: string]: {
      outcomes: {
        [k: string]: Outcome;
      };
    };
  };
  decision?:
    | {
        status: "published";
      }
    | {
        status: "cancelled";
        reason: LocalizedText;
      };
}
export interface Submission {
  schemaVersion: 1;
  summary: LocalizedText;
  initialIdea?: LocalizedText;
  project?: {
    name?: string;
    description?: LocalizedText;
    instructions?: LocalizedText;
    technologies?: string[];
  };
  changes: LocalizedText;
  verification: {
    status: "passed" | "partial" | "failed" | "not-run";
    details: LocalizedText;
  };
  limitations?: LocalizedText;
}
export interface Twist {
  schemaVersion: 1;
  description: LocalizedText;
}
