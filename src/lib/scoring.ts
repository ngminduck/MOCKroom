import type {
  ExamResult,
  ParsedTest,
  Question,
  ReviewState,
  SelfGrade,
  UserAnswer,
} from "@/lib/types";
import { isAnswered } from "@/lib/utils";
import { getTestQuestions } from "@/lib/parser/parse-reading";

const UK_TO_US_SPELLING: Readonly<Record<string, string>> = {
  aeroplane: "airplane",
  ageing: "aging",
  aluminium: "aluminum",
  amongst: "among",
  anaemia: "anemia",
  analogue: "analog",
  analyse: "analyze",
  analysed: "analyzed",
  analysing: "analyzing",
  apologise: "apologize",
  apologised: "apologized",
  archaeology: "archeology",
  artefact: "artifact",
  artefacts: "artifacts",
  backwards: "backward",
  behaviour: "behavior",
  behaviours: "behaviors",
  burnt: "burned",
  cancelled: "canceled",
  cancelling: "canceling",
  catalogue: "catalog",
  catalogues: "catalogs",
  categorise: "categorize",
  centre: "center",
  centres: "centers",
  characterise: "characterize",
  cheque: "check",
  civilisation: "civilization",
  civilisations: "civilizations",
  colour: "color",
  colours: "colors",
  coloured: "colored",
  colourful: "colorful",
  criticise: "criticize",
  defence: "defense",
  dialogue: "dialog",
  diarrhoea: "diarrhea",
  draught: "draft",
  dreamt: "dreamed",
  emphasise: "emphasize",
  encyclopaedia: "encyclopedia",
  enrol: "enroll",
  favourite: "favorite",
  favourites: "favorites",
  fibre: "fiber",
  flavour: "flavor",
  foetus: "fetus",
  forwards: "forward",
  fulfil: "fulfill",
  globalisation: "globalization",
  grey: "gray",
  haemoglobin: "hemoglobin",
  harbour: "harbor",
  honour: "honor",
  humour: "humor",
  industrialisation: "industrialization",
  industrialise: "industrialize",
  jewellery: "jewelry",
  kilometre: "kilometer",
  kilometres: "kilometers",
  labelled: "labeled",
  labelling: "labeling",
  labour: "labor",
  learnt: "learned",
  leukaemia: "leukemia",
  licence: "license",
  litre: "liter",
  litres: "liters",
  manoeuvre: "maneuver",
  maths: "math",
  maximise: "maximize",
  mediaeval: "medieval",
  memorise: "memorize",
  metre: "meter",
  metres: "meters",
  minimise: "minimize",
  modelled: "modeled",
  modelling: "modeling",
  modernise: "modernize",
  neighbour: "neighbor",
  neighbours: "neighbors",
  neighbourhood: "neighborhood",
  oestrogen: "estrogen",
  organisation: "organization",
  organisations: "organizations",
  organise: "organize",
  organised: "organized",
  paediatric: "pediatric",
  plough: "plow",
  practise: "practice",
  prioritise: "prioritize",
  programme: "program",
  programmes: "programs",
  realise: "realize",
  realised: "realized",
  recognise: "recognize",
  recognised: "recognized",
  skilful: "skillful",
  specialise: "specialize",
  spelt: "spelled",
  spilt: "spilled",
  spoilt: "spoiled",
  standardise: "standardize",
  summarise: "summarize",
  theatre: "theater",
  theatres: "theaters",
  towards: "toward",
  afterwards: "afterward",
  travelled: "traveled",
  traveller: "traveler",
  travellers: "travelers",
  travelling: "traveling",
  tyre: "tire",
  tyres: "tires",
  urbanisation: "urbanization",
  utilise: "utilize",
  visualise: "visualize",
  whilst: "while",
};

const ONES_WORDS: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS_WORDS: Readonly<Record<string, number>> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const ORDINAL_WORDS: Readonly<Record<string, string>> = {
  first: "1st",
  second: "2nd",
  third: "3rd",
  fourth: "4th",
  fifth: "5th",
  sixth: "6th",
  seventh: "7th",
  eighth: "8th",
  ninth: "9th",
  tenth: "10th",
};

function canonicalizeCompletionTokens(text: string): string {
  // Join hyphenated number words like "twenty-one" -> "21".
  let result = text.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/g,
    (_, tens: string, ones: string) => String((TENS_WORDS[tens] ?? 0) + (ONES_WORDS[ones] ?? 0)),
  );

  // Convert standalone hyphenated words consistently and normalize UK/US spelling + number words.
  result = result
    .split(" ")
    .map((token) => {
      if (token in ONES_WORDS) return String(ONES_WORDS[token]);
      if (token in TENS_WORDS) return String(TENS_WORDS[token]);
      if (token in ORDINAL_WORDS) return ORDINAL_WORDS[token]!;
      return UK_TO_US_SPELLING[token] ?? token;
    })
    .join(" ");

  return result;
}

function expandOptionalParentheticals(raw: string): string[] {
  const match = raw.match(/\(([^()]+)\)/);
  if (!match || match.index === undefined) return [raw];

  const before = raw.slice(0, match.index);
  const inside = match[1]!.trim();
  const after = raw.slice(match.index + match[0].length);

  const alternatives = inside
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);

  const expanded: string[] = [
    ...expandOptionalParentheticals(`${before} ${after}`.replace(/\s+/g, " ").trim()),
  ];

  for (const alt of alternatives) {
    expanded.push(
      ...expandOptionalParentheticals(`${before} ${alt} ${after}`.replace(/\s+/g, " ").trim()),
    );
  }

  return Array.from(new Set(expanded.filter(Boolean)));
}

function normalizeValue(value: string, type: Question["type"]) {
  let normalized = value
    .normalize("NFKC")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (type === "true_false_not_given" || type === "yes_no_not_given") {
    if (/^(t|true)$/.test(normalized)) return "true";
    if (/^(f|false)$/.test(normalized)) return "false";
    if (/^(y|yes)$/.test(normalized)) return "yes";
    if (/^(n|no)$/.test(normalized)) return "no";
    if (/^(ng|not given)$/.test(normalized)) return "not given";
    return normalized;
  }

  if (type === "multiple_choice" || type === "multiple_choice_multi") {
    const stripped = normalized
      .replace(/^(?:option|letter|choice|answer)\s+/i, "")
      .replace(/[.,;:!?()[\]{}]/g, " ")
      .trim();
    const tokens = stripped.match(/\b[a-z]\b/g);
    if (tokens?.length) return tokens.join("");
    return stripped.replace(/[^a-z]/g, "");
  }

  if (type === "matching_headings") {
    const stripped = normalized
      .replace(/^(?:heading|roman)\s+/i, "")
      .replace(/[.,;:!?()[\]{}]/g, " ")
      .trim();
    const roman = stripped.match(/\b(?:x{1,2}(?:ix|iv|v?i{0,3})|ix|iv|v?i{1,3}|v)\b/);
    if (roman) return roman[0];
    const letter = stripped.match(/\b[a-z]\b/);
    if (letter) return letter[0];
    return stripped.replace(/[^ivx]/g, "");
  }

  if (
    type === "matching_information" ||
    type === "matching_features" ||
    type === "matching_sentence_endings"
  ) {
    const stripped = normalized
      .replace(/^(?:paragraph|section|option|feature|person|ending|letter|box)\s+/i, "")
      .replace(/[.,;:!?()[\]{}]/g, " ")
      .trim();
    const letter = stripped.match(/\b[a-z]\b/);
    if (letter) return letter[0];
    const roman = stripped.match(/\b(?:x{1,2}(?:ix|iv|v?i{0,3})|ix|iv|v?i{1,3}|v)\b/);
    if (roman) return roman[0];
    return stripped.replace(/[^a-z]/g, "");
  }

  normalized = normalized
    .replace(/[.,;:!?"“”()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  normalized = normalized.replace(/^(?:the|a|an)\s+/, "");
  return canonicalizeCompletionTokens(normalized);
}

function normalizeMultiLetters(values: string[]): Set<string> {
  const letters = new Set<string>();
  for (const val of values) {
    const norm = normalizeValue(val, "multiple_choice_multi");
    for (const ch of norm) {
      if (ch >= "a" && ch <= "z") letters.add(ch);
    }
  }
  return letters;
}

function toArray(value: UserAnswer | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

function isCompletionType(type: Question["type"]) {
  return (
    type === "sentence_completion" ||
    type === "summary_completion" ||
    type === "notes_completion" ||
    type === "table_completion" ||
    type === "diagram_labelling" ||
    type === "short_answer"
  );
}

export function isQuestionCorrect(question: Question, answer: UserAnswer | undefined) {
  if (!question.answer?.length) return false;
  const rawValues = toArray(answer);
  const values = rawValues.map((value) => normalizeValue(value, question.type)).filter(Boolean);
  if (!values.length) return false;

  const isCompletion = isCompletionType(question.type);
  const expandedExpected = isCompletion
    ? question.answer.flatMap((value) => expandOptionalParentheticals(value))
    : question.answer;

  const expected = expandedExpected
    .map((value) => normalizeValue(value, question.type))
    .filter(Boolean);
  if (!expected.length) return false;

  if (question.answerMode === "all") {
    if (question.type === "multiple_choice_multi") {
      const actualLetters = normalizeMultiLetters(rawValues);
      const targetLetters = normalizeMultiLetters(question.answer);
      if (actualLetters.size !== targetLetters.size || actualLetters.size === 0) return false;
      return Array.from(targetLetters).every((letter) => actualLetters.has(letter));
    }
    const actual = new Set(values);
    const target = new Set(expected);
    if (actual.size !== target.size) return false;
    return Array.from(target).every((value) => actual.has(value));
  }

  if (question.answerMode === "any") {
    return values.some((value) => expected.includes(value));
  }

  return expected.includes(values[0]!);
}

export function getAutoGradeStatus(question: Question, answer: UserAnswer | undefined) {
  if (!isAnswered(answer)) return "unanswered" as const;
  return isQuestionCorrect(question, answer) ? ("correct" as const) : ("incorrect" as const);
}

export function computeResult(
  test: ParsedTest,
  selectedPassageIds: string[],
  answers: Record<number, UserAnswer>,
  review: ReviewState,
  autoGraded: boolean,
): ExamResult {
  const questions = getTestQuestions(test, selectedPassageIds);
  let correct = 0;
  let incorrect = 0;
  let unanswered = 0;
  let ungraded = 0;

  questions.forEach((question) => {
    const answer = answers[question.number];
    if (autoGraded) {
      if (!isAnswered(answer)) {
        unanswered += 1;
      } else if (isQuestionCorrect(question, answer)) {
        correct += 1;
      } else {
        incorrect += 1;
      }
      return;
    }

    const grade: SelfGrade = review.grades[question.number] ?? null;
    if (grade === "correct") correct += 1;
    else if (grade === "incorrect") incorrect += 1;
    else if (!isAnswered(answer)) unanswered += 1;
    else ungraded += 1;
  });

  return {
    score: correct,
    total: questions.length,
    correct,
    incorrect,
    unanswered,
    ungraded,
    autoGraded,
  };
}

export function getQuestionStatus(
  question: Question,
  answer: UserAnswer | undefined,
  review: ReviewState,
  autoGraded: boolean,
) {
  if (autoGraded) return getAutoGradeStatus(question, answer);
  const grade = review.grades[question.number];
  if (grade) return grade;
  return isAnswered(answer) ? ("ungraded" as const) : ("unanswered" as const);
}

export function formatCorrectAnswer(question: Question) {
  if (!question.answer?.length) return "";
  if (question.answerMode === "any") return question.answer.join(" / ");
  return question.answer.join(", ");
}

export function isAutoGradable(test: ParsedTest, selectedPassageIds: string[]) {
  const questions = getTestQuestions(test, selectedPassageIds);
  return questions.length > 0 && questions.every((question) => question.answer?.length);
}

export function countAnswered(questions: Question[], answers: Record<number, UserAnswer>) {
  return questions.filter((question) => isAnswered(answers[question.number])).length;
}
