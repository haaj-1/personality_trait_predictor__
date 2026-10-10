import type { TraitKey } from "@/lib/model";

/**
 * Human-facing copy for each trait. Written to be descriptive, not
 * evaluative: neither pole is "better", and nothing here predicts jobs,
 * relationships or success. Order matches the model: EXT, EST, AGR, CSN, OPN.
 */
export type TraitContent = {
  key: TraitKey;
  name: string;
  /** Short letter used in the radar chart and small labels. */
  letter: string;
  definition: string;
  low: { label: string; description: string; notice: string[] };
  high: { label: string; description: string; notice: string[] };
  middle: string;
};

export const TRAITS: TraitContent[] = [
  {
    key: "extraversion",
    name: "Extraversion",
    letter: "E",
    definition: "Where you tend to get your energy: from people and activity, or from quiet and depth.",
    low: {
      label: "Reserved",
      description:
        "You likely recharge in quieter settings and prefer a few close conversations to a crowded room. You may think before speaking and enjoy time on your own without feeling you are missing out.",
      notice: [
        "Long social events leave you wanting time alone afterwards.",
        "You would rather listen first and speak when you have something to add.",
        "Small groups and one-to-one conversations suit you better than big gatherings.",
      ],
    },
    high: {
      label: "Outgoing",
      description:
        "You likely draw energy from being around people and tend to seek out conversation, activity and new faces. You may think out loud and be comfortable being noticed.",
      notice: [
        "You start conversations with strangers without much effort.",
        "Quiet stretches on your own can start to feel flat.",
        "You often process ideas by talking them through with someone.",
      ],
    },
    middle:
      "You sit near the middle: sociable when the moment calls for it, and just as happy to step back. Many people land here, and it often means you can adapt to the room.",
  },
  {
    key: "neuroticism",
    name: "Neuroticism",
    letter: "N",
    definition: "How strongly you tend to feel stress, worry and changes in mood. Sometimes called emotional sensitivity.",
    low: {
      label: "Even-keeled",
      description:
        "You likely stay fairly steady under pressure, and setbacks tend not to linger. Worry and irritation come and go without taking over your day.",
      notice: [
        "Stressful news rarely keeps you up at night.",
        "Your mood stays fairly constant from one day to the next.",
        "Other people sometimes read you as calm, even when things are hectic.",
      ],
    },
    high: {
      label: "Sensitive",
      description:
        "You likely feel things intensely and notice stress, worry or mood shifts quickly. That same sensitivity often comes with strong awareness of risks and of how situations affect you.",
      notice: [
        "You tend to replay worries or think through what could go wrong.",
        "Your mood can shift noticeably with what is happening around you.",
        "Rest, routine and support make a clear difference to how you feel.",
      ],
    },
    middle:
      "You sit near the middle: you feel stress when it is there, and usually find your way back to steady ground. This is a common and balanced place to be.",
  },
  {
    key: "agreeableness",
    name: "Agreeableness",
    letter: "A",
    definition: "How much you orient towards other people's feelings and needs compared with your own view and interests.",
    low: {
      label: "Direct",
      description:
        "You likely say what you think and are comfortable with disagreement. You may weigh a situation on its merits before considering how people feel about it, and you are not easily swayed by sympathy alone.",
      notice: [
        "You would rather be frank than smooth things over.",
        "You are comfortable pushing back in a debate.",
        "Other people's problems interest you most when you can actually help solve them.",
      ],
    },
    high: {
      label: "Warm",
      description:
        "You likely tune in to how others feel and go out of your way to help or keep the peace. You may find it natural to trust people and to put their comfort high on your list.",
      notice: [
        "You notice quickly when someone in the room is uncomfortable.",
        "You make time for other people, even when you are busy.",
        "Conflict tends to feel unpleasant, so you look for common ground.",
      ],
    },
    middle:
      "You sit near the middle: considerate of others while still willing to hold your ground. You can probably switch between warmth and directness depending on what the situation needs.",
  },
  {
    key: "conscientiousness",
    name: "Conscientiousness",
    letter: "C",
    definition: "How much you prefer structure, planning and follow-through compared with flexibility and spontaneity.",
    low: {
      label: "Spontaneous",
      description:
        "You likely prefer to keep options open and go with the flow, rather than plan everything in advance. Rules and schedules can feel confining, and you are comfortable improvising.",
      notice: [
        "Your plans tend to be loose outlines, not fixed timetables.",
        "You are comfortable leaving things for later and adjusting as you go.",
        "Tidiness matters to you less than getting on with what interests you.",
      ],
    },
    high: {
      label: "Organised",
      description:
        "You likely like order, plan ahead and follow through on what you start. Details and deadlines tend to stay on your radar, and you feel settled when things are in their place.",
      notice: [
        "You keep lists, schedules or systems for getting things done.",
        "You notice small details others miss.",
        "Unfinished tasks tend to stay on your mind until they are done.",
      ],
    },
    middle:
      "You sit near the middle: organised where it counts, relaxed where it does not. You can likely plan when needed without needing everything to be planned.",
  },
  {
    key: "openness",
    name: "Openness",
    letter: "O",
    definition: "How drawn you are to ideas, imagination and new experiences compared with the concrete and familiar.",
    low: {
      label: "Grounded",
      description:
        "You likely prefer the practical and the proven, and value things that work over things that are novel. You may enjoy depth in familiar interests more than constant change.",
      notice: [
        "You prefer clear, concrete explanations to abstract theory.",
        "Tried-and-tested approaches appeal to you more than experiments.",
        "You enjoy getting really good at things you already know you like.",
      ],
    },
    high: {
      label: "Curious",
      description:
        "You likely enjoy ideas, imagination and new experiences for their own sake. Abstract questions, art or unfamiliar ways of thinking tend to hold your attention.",
      notice: [
        "Your mind wanders to ideas and what-ifs.",
        "You enjoy words, concepts or art that make you think.",
        "New experiences often appeal to you simply because they are new.",
      ],
    },
    middle:
      "You sit near the middle: open to new ideas when they are useful, and comfortable with the familiar. You probably balance curiosity with a practical streak.",
  },
];

export const ANSWER_OPTIONS = [
  { value: 1, label: "Strongly disagree", short: "Strongly disagree" },
  { value: 2, label: "Disagree", short: "Disagree" },
  { value: 3, label: "Neutral", short: "Neutral" },
  { value: 4, label: "Agree", short: "Agree" },
  { value: 5, label: "Strongly agree", short: "Strongly agree" },
] as const;

export const LENGTHS = [
  { id: "quick", k: 20, name: "Quick", minutes: 3 },
  { id: "standard", k: 30, name: "Standard", minutes: 5 },
  { id: "full", k: 50, name: "Full", minutes: 8 },
] as const;
export type LengthId = (typeof LENGTHS)[number]["id"];

/** Answering is allowed to stop here or later ("finish early"). */
export const MIN_ANSWERS = 10;

export const CITATIONS = {
  ipip: {
    label: "International Personality Item Pool (IPIP)",
    url: "https://ipip.ori.org/",
    note: "The 50 statements are the IPIP Big-Five Factor Markers (Goldberg, 1992). They are in the public domain.",
  },
  goldberg: {
    label:
      "Goldberg, L. R. (1992). The development of markers for the Big-Five factor structure. Psychological Assessment, 4(1), 26–42.",
    url: "https://doi.org/10.1037/1040-3590.4.1.26",
  },
  dataset: {
    label: "Open Psychometrics, Big Five (IPIP-FFM) responses, 2016–2018",
    url: "https://openpsychometrics.org/_rawdata/",
    note: "About a million anonymous online responses, released for research.",
  },
} as const;
