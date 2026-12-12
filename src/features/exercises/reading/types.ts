export type ReadingPartRole =
  | "notices"
  | "matching_people"
  | "comprehension"
  | "missing_sentences"
  | "mc_cloze"
  | "open_cloze";

export type NoticeStyle = "message" | "email" | "poster" | "sign" | "notice";

export type ReadingNoticeCard = {
  id: string;
  label?: string;
  heading?: string;
  body: string;
  footer?: string;
  style: NoticeStyle;
};

export type ReadingChoiceOption = {
  id: string;
  label: string;
  text: string;
};

export type ReadingBankOption = {
  id: string;
  label: string;
  title: string;
  description: string;
  fullText: string;
};

export type PassageSegment =
  | { kind: "text"; text: string }
  | { kind: "gap"; questionNumber: number; itemId: string };

export type ReadingPart1Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  notice: ReadingNoticeCard;
  options: ReadingChoiceOption[];
};

export type ReadingPart2Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
};

export type ReadingPart3Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  options: ReadingChoiceOption[];
};

export type ReadingPart4Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
};

export type ReadingPart5Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  options: ReadingChoiceOption[];
};

export type ReadingPart6Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  maxWords: number;
  placeholder: string;
};

export type ReadingPart1Model = {
  partId: string;
  partKey: string;
  position: 1;
  role: "notices";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  items: ReadingPart1Item[];
};

export type ReadingPart2Model = {
  partId: string;
  partKey: string;
  position: 2;
  role: "matching_people";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  bankHeading: string;
  bank: ReadingBankOption[];
  items: ReadingPart2Item[];
};

export type ReadingPart3Model = {
  partId: string;
  partKey: string;
  position: 3;
  role: "comprehension";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: string[];
  items: ReadingPart3Item[];
};

export type ReadingPart4Model = {
  partId: string;
  partKey: string;
  position: 4;
  role: "missing_sentences";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  bank: ReadingBankOption[];
  items: ReadingPart4Item[];
};

export type ReadingPart5Model = {
  partId: string;
  partKey: string;
  position: 5;
  role: "mc_cloze";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  items: ReadingPart5Item[];
};

export type ReadingPart6Model = {
  partId: string;
  partKey: string;
  position: 6;
  role: "open_cloze";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  items: ReadingPart6Item[];
};

export type ReadingPartModel =
  | ReadingPart1Model
  | ReadingPart2Model
  | ReadingPart3Model
  | ReadingPart4Model
  | ReadingPart5Model
  | ReadingPart6Model;

export type ReadingPaperModel = {
  exerciseId: string;
  title: string;
  totalQuestions: number;
  parts: [
    ReadingPart1Model,
    ReadingPart2Model,
    ReadingPart3Model,
    ReadingPart4Model,
    ReadingPart5Model,
    ReadingPart6Model,
  ];
};
