import type { LlmOutputs } from "../schema";

export const TORRES_APRIL = `Deposition of Elena Torres — April 12, 2024

Q: What time did you leave the office on February 18th?
A: Around 8 pm. I remember checking the lobby clock as I walked out.

Q: How fast were you driving approaching the Oak Avenue intersection?
A: About 30 miles per hour. Traffic was light.

Q: What color was the traffic signal when you entered the intersection?
A: It was green. Definitely green.

Q: Were you using your phone at the time of the collision?
A: No, both of my hands were on the steering wheel the entire time.`;

export const TORRES_OCTOBER = `Deposition of Elena Torres — October 4, 2024

Q: What time did you leave work on February 18th?
A: 8:05 pm, according to my badge swipe.

Q: What was your approximate speed approaching Oak Avenue?
A: Probably 32 miles per hour.

Q: Looking back at the signal at Oak Avenue, what color was it when you entered?
A: I think it had already turned red right before I crossed the line.

Q: What were you doing in the seconds right before impact?
A: I was typing a quick reply to my manager on my phone.`;

const earlierExtraction = {
  claims: [
    {
      id: "c1",
      turn: 1,
      quote: "Around 8 pm.",
      proposition: "The witness left the office around 8 pm on February 18th.",
      qud: "What time did the witness leave work on February 18th?",
      answerType: "time" as const,
      answer: null,
      valueText: "Around 8 pm",
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c2",
      turn: 2,
      quote: "About 30 miles per hour.",
      proposition: "The witness was driving about 30 mph approaching Oak Avenue.",
      qud: "How fast was the witness driving approaching Oak Avenue?",
      answerType: "quantity" as const,
      answer: null,
      valueText: "About 30",
      unit: "mph",
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c3",
      turn: 3,
      quote: "It was green. Definitely green.",
      proposition: "The traffic signal was green when the witness entered the intersection.",
      qud: "Was the traffic signal green when the witness entered the Oak Avenue intersection?",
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
      id: "c4",
      turn: 4,
      quote: "both of my hands were on the steering wheel the entire time.",
      proposition: "Both of the witness's hands were on the steering wheel throughout the approach.",
      qud: "Were both of the witness's hands on the steering wheel right before impact?",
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
  ],
};

const laterExtraction = {
  claims: [
    {
      id: "c1",
      turn: 1,
      quote: "8:05 pm, according to my badge swipe.",
      proposition: "The witness left work at 8:05 pm on February 18th.",
      qud: "What time did the witness leave work on February 18th?",
      answerType: "time" as const,
      answer: null,
      valueText: "8:05 pm",
      unit: null,
      whenText: null,
      windowText: null,
      meridiem: "pm" as const,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c2",
      turn: 2,
      quote: "Probably 32 miles per hour.",
      proposition: "The witness was driving approximately 32 mph approaching Oak Avenue.",
      qud: "How fast was the witness driving approaching Oak Avenue?",
      answerType: "quantity" as const,
      answer: null,
      valueText: "32",
      unit: "mph",
      whenText: null,
      windowText: null,
      meridiem: null,
      nonAssertion: false,
      readings: [],
      assumptions: [],
    },
    {
      id: "c3",
      turn: 3,
      quote: "I think it had already turned red right before I crossed the line.",
      proposition: "The traffic signal was red when the witness entered the intersection.",
      qud: "Was the traffic signal red when the witness entered the Oak Avenue intersection?",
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
      id: "c4",
      turn: 4,
      quote: "I was typing a quick reply to my manager on my phone.",
      proposition: "The witness was typing a message on her phone right before impact.",
      qud: "Was the witness typing a message on her phone right before impact?",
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
  ],
};

export const TORRES_OUTPUTS: LlmOutputs = {
  extraction: { earlier: earlierExtraction, later: laterExtraction },
  extractionCheck: { earlier: earlierExtraction, later: laterExtraction },
  alignment: {
    clusters: [
      { label: "Departure time from office", members: ["E1", "L1"] },
      { label: "Vehicle speed approaching Oak Ave", members: ["E2", "L2"] },
      { label: "Traffic signal color at intersection", members: ["E3", "L3"] },
      { label: "Phone use & hands on wheel", members: ["E4", "L4"] },
    ],
    relations: [
      {
        from: "E1",
        to: "L1",
        kind: "SAME",
        basis: "lexical",
        strength: "strict",
        gloss: "Both depositions ask what time the witness left work on February 18th.",
        underReadings: [],
      },
      {
        from: "E2",
        to: "L2",
        kind: "SAME",
        basis: "lexical",
        strength: "strict",
        gloss: "Both depositions ask the vehicle's speed approaching Oak Avenue.",
        underReadings: [],
      },
      {
        from: "E3",
        to: "L3",
        kind: "EXCLUDES",
        basis: "lexical",
        strength: "strict",
        gloss: "A traffic signal cannot be simultaneously green and red for the same lane.",
        underReadings: [],
      },
      {
        from: "E4",
        to: "L4",
        kind: "EXCLUDES",
        basis: "world",
        strength: "strict",
        gloss: "Typing a message on a phone requires taking at least one hand off the steering wheel.",
        underReadings: [],
      },
    ],
  },
  smoke: {
    flags: [
      { earlierTurn: 1, laterTurn: 1, summary: "Left around 8 pm vs. 8:05 pm" },
      { earlierTurn: 2, laterTurn: 2, summary: "About 30 mph vs. 32 mph" },
      { earlierTurn: 3, laterTurn: 3, summary: "Traffic light was green vs. already turned red" },
      { earlierTurn: 4, laterTurn: 4, summary: "Both hands on wheel vs. typing a reply on phone" },
    ],
  },
  recheck: null,
};
