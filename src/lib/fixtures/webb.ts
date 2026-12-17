import type { LlmOutputs } from "../schema";

export const WEBB_MARCH = `Deposition of Marcus Webb — March 14, 2023

Q: Where were you on the evening of November 3rd?
A: I was at home all evening. I ordered pizza around 7pm and watched TV.

Q: Did you speak to anyone that night?
A: No, I was alone. My wife was visiting her sister in Portland.

Q: What time did you go to sleep?
A: Around 10, maybe 10:30. I had work the next morning.

Q: Have you ever been to the Hargrove Street warehouse?
A: No, never. I don't even know where that is.

Q: Do you own a grey Honda Civic?
A: I did at the time, yes. I sold it in January.

Q: Had you met Daniel Cho before November 3rd?
A: No. I'd never heard of him before this whole thing started.`;

export const WEBB_SEPTEMBER = `Deposition of Marcus Webb — September 9, 2023

Q: Walk me through the evening of November 3rd again.
A: I was home. I think I went out briefly to get some groceries, maybe around 7:30, but came right back.

Q: You mentioned last time you ordered pizza. Now you're saying groceries?
A: I might have done both. I don't remember exactly, it was almost a year ago.

Q: Did anyone see you that evening?
A: My neighbor, Tom, might have seen me. We waved or something in the parking lot.

Q: What time did you go to sleep?
A: It was late. Midnight maybe. I had trouble sleeping.

Q: Had you ever visited the Hargrove Street area?
A: I mean, I've driven through that part of town. I didn't say I'd never been in that general area.

Q: And Daniel Cho — did you know him?
A: I knew of him. We had mutual friends. I don't think I'd met him face to face.`;

const earlierExtraction = {
  claims: [
    {
      id: "c1",
      turn: 1,
      quote: "I was at home all evening.",
      proposition: "The witness stayed at home for the entire evening of November 3rd.",
      qud: "Was the witness at home for the entire evening of November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: "all evening",
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c2",
      turn: 1,
      quote: "I ordered pizza around 7pm",
      proposition: "The witness ordered pizza around 7pm on November 3rd.",
      qud: "Did the witness order pizza on the evening of November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: "around 7pm",
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c3",
      turn: 2,
      quote: "No, I was alone.",
      proposition: "The witness was alone on the evening of November 3rd.",
      qud: "Was the witness alone on the evening of November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: "night",
      meridiem: null,
      nonAssertion: false,
      readings: [
        {
          id: "r1",
          gloss: "alone at home because his wife was out of town (not excluding passing a neighbor outside)",
          anchor: "My wife was visiting her sister in Portland",
        },
      ],
      assumptions: [],
    },
    {
      id: "c4",
      turn: 3,
      quote: "Around 10, maybe 10:30.",
      proposition: "The witness went to sleep around 10 or 10:30 pm on November 3rd.",
      qud: "What time did the witness go to sleep on November 3rd?",
      answerType: "time" as const,
      answer: null,
      valueText: "Around 10, maybe 10:30",
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c5",
      turn: 4,
      quote: "No, never.",
      proposition: "The witness has never been to the Hargrove Street warehouse.",
      qud: "Has the witness ever been to the Hargrove Street warehouse?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c6",
      turn: 4,
      quote: "I don't even know where that is.",
      proposition: "The witness does not know where the Hargrove Street warehouse is located.",
      qud: "Does the witness know where the Hargrove Street warehouse is located?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [
        {
          kind: "referent" as const,
          detail: "“that” could refer specifically to the warehouse building or to Hargrove Street generally.",
        },
      ],
    },
    {
      id: "c7",
      turn: 5,
      quote: "I did at the time, yes. I sold it in January.",
      proposition: "The witness owned a grey Honda Civic in November and sold it in January.",
      qud: "Did the witness own a grey Honda Civic on November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c8",
      turn: 6,
      quote: "No.",
      proposition: "The witness had not met Daniel Cho before November 3rd.",
      qud: "Had the witness met Daniel Cho in person before November 3rd?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c9",
      turn: 6,
      quote: "I'd never heard of him before this whole thing started.",
      proposition: "The witness had never heard of Daniel Cho before these events.",
      qud: "Had the witness ever heard of Daniel Cho before November 3rd?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
  ],
};

const laterExtraction = {
  claims: [
    {
      id: "c1",
      turn: 1,
      quote: "I think I went out briefly to get some groceries, maybe around 7:30, but came right back.",
      proposition: "The witness went out briefly to get groceries around 7:30 pm on November 3rd.",
      qud: "Did the witness leave home during the evening of November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: "around 7:30",
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c2",
      turn: 2,
      quote: "I might have done both.",
      proposition: "The witness may have both ordered pizza and bought groceries on November 3rd.",
      qud: "Did the witness buy groceries on the evening of November 3rd?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c3",
      turn: 2,
      quote: "I don't remember exactly, it was almost a year ago.",
      proposition: "The witness does not remember the exact food details from November 3rd.",
      qud: "Does the witness remember whether he ordered pizza or got groceries?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: true,
      readings: [],
      assumptions: [],
    },
    {
      id: "c4",
      turn: 3,
      quote: "We waved or something in the parking lot.",
      proposition: "The witness waved at his neighbor Tom in the parking lot that evening.",
      qud: "Did the witness exchange a wave with a neighbor in the parking lot that evening?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: "evening",
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [
        {
          kind: "time_frame" as const,
          detail: "“that evening” carries over November 3rd from Turn 1.",
        },
      ],
    },
    {
      id: "c5",
      turn: 4,
      quote: "Midnight maybe.",
      proposition: "The witness went to sleep around midnight on November 3rd.",
      qud: "What time did the witness go to sleep on November 3rd?",
      answerType: "time" as const,
      answer: null,
      valueText: "Midnight maybe",
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [
        {
          id: "r1",
          gloss: "went to bed around 10–10:30 but did not fall asleep until midnight",
          anchor: "I had trouble sleeping",
        },
      ],
      assumptions: [
        {
          kind: "time_frame" as const,
          detail: "Date carried over from earlier question in the September deposition.",
        },
      ],
    },
    {
      id: "c6",
      turn: 5,
      quote: "I've driven through that part of town.",
      proposition: "The witness has driven through the general Hargrove Street area.",
      qud: "Has the witness ever driven through the Hargrove Street area?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [
        {
          kind: "time_frame" as const,
          detail: "Does not specify whether he drove through that area before or after March 2023.",
        },
      ],
    },
    {
      id: "c7",
      turn: 6,
      quote: "I knew of him. We had mutual friends.",
      proposition: "The witness knew of Daniel Cho through mutual friends.",
      qud: "Did the witness know of Daniel Cho?",
      answerType: "polar" as const,
      answer: "yes" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [
        {
          kind: "time_frame" as const,
          detail: "September question did not restate “before November 3rd.”",
        },
      ],
    },
    {
      id: "c8",
      turn: 6,
      quote: "I don't think I'd met him face to face.",
      proposition: "The witness does not think he had met Daniel Cho face to face.",
      qud: "Had the witness met Daniel Cho in person?",
      answerType: "polar" as const,
      answer: "no" as const,
      valueText: null,
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
  ],
};

export const WEBB_OUTPUTS: LlmOutputs = {
  extraction: { earlier: earlierExtraction, later: laterExtraction },
  extractionCheck: { earlier: earlierExtraction, later: laterExtraction },
  alignment: {
    clusters: [
      { label: "Evening of November 3rd (whereabouts)", members: ["E1", "E2", "E3", "L1", "L2", "L3", "L4"] },
      { label: "Sleep time on November 3rd", members: ["E4", "L5"] },
      { label: "Hargrove Street warehouse & area", members: ["E5", "E6", "L6"] },
      { label: "Grey Honda Civic ownership", members: ["E7"] },
      { label: "Acquaintance with Daniel Cho", members: ["E8", "E9", "L7", "L8"] },
    ],
    relations: [
      {
        from: "E1",
        to: "L1",
        kind: "NEGATION",
        basis: "lexical",
        strength: "strict",
        gloss: "Staying at home for the entire evening directly excludes leaving home during that evening.",
        underReadings: [],
      },
      {
        from: "E2",
        to: "L2",
        kind: "INDEPENDENT",
        basis: "lexical",
        strength: "strict",
        gloss: "Ordering pizza and picking up groceries can both happen on the same evening.",
        underReadings: [],
      },
      {
        from: "E3",
        to: "L4",
        kind: "EXCLUDES",
        basis: "world",
        strength: "default",
        gloss: "Being alone all evening normally excludes exchanging waves with a neighbor in the parking lot.",
        underReadings: [
          {
            reading: "E3.r1",
            kind: "INDEPENDENT",
            gloss: "Being alone inside the house while one's wife is away is compatible with briefly waving to a neighbor outside.",
          },
        ],
      },
      {
        from: "E4",
        to: "L5",
        kind: "SAME",
        basis: "lexical",
        strength: "strict",
        gloss: "Both depositions ask what time the witness went to sleep on November 3rd.",
        underReadings: [
          {
            reading: "L5.r1",
            kind: "ORDER",
            gloss: "Getting into bed (10–10:30) precedes falling asleep (midnight).",
          },
        ],
      },
      {
        from: "E5",
        to: "L6",
        kind: "ENTAILS",
        basis: "lexical",
        strength: "strict",
        gloss: "Visiting the Hargrove Street warehouse entails having been in that general area, but not vice versa.",
        underReadings: [],
      },
      {
        from: "L6",
        to: "E6",
        kind: "ENTAILS",
        basis: "world",
        strength: "default",
        gloss: "Driving through a part of town usually gives someone awareness of where its streets or notable sites are.",
        underReadings: [],
      },
      {
        from: "L7",
        to: "E9",
        kind: "ENTAILS",
        basis: "lexical",
        strength: "strict",
        gloss: "Knowing of someone entails having heard of them.",
        underReadings: [],
      },
      {
        from: "E8",
        to: "L8",
        kind: "SAME",
        basis: "lexical",
        strength: "strict",
        gloss: "Both questions ask whether the witness had met Daniel Cho in person.",
        underReadings: [],
      },
    ],
  },
  // Mirrors the broken app's original 9-chip smoke output so the Dismissed panel shows every false positive caught & explained
  smoke: {
    flags: [
      { earlierTurn: 1, laterTurn: 1, summary: "Home all evening vs. went out for groceries around 7:30" },
      { earlierTurn: 2, laterTurn: 3, summary: "Alone all night vs. neighbor Tom saw him in the parking lot" },
      { earlierTurn: 3, laterTurn: 4, summary: "Sleep around 10–10:30 vs. midnight" },
      { earlierTurn: 4, laterTurn: 5, summary: "Never been to / don't know Hargrove warehouse vs. driven through area" },
      { earlierTurn: 6, laterTurn: 6, summary: "Never heard of Daniel Cho vs. knew of him / not met face to face" },
      { earlierTurn: 1, laterTurn: 2, summary: "Ordered pizza vs. might have done both pizza and groceries" },
      { earlierTurn: 5, laterTurn: 5, summary: "Owned grey Honda Civic vs. driven through that part of town" },
    ],
  },
  recheck: null,
};
