import type { AIPlan, AIPlanStep } from "../../src/ai/plan.ts";
import type { Axis, Primitive, Triple } from "../../src/cad/types.ts";
import type { Example, recipes } from "./recipes.ts";

export type Family = keyof typeof recipes;
export type ArabicStyle = {
  register: "msa" | "palestinian";
  numerals: "western" | "arabicIndic";
  notation: "arabic" | "mixed";
  wording: "first" | "second";
};

export function arabicStyle(sourceIndex: number): ArabicStyle {
  return {
    register: sourceIndex % 2 === 0 ? "msa" : "palestinian",
    numerals: Math.floor(sourceIndex / 2) % 2 === 0 ? "western" : "arabicIndic",
    notation: Math.floor(sourceIndex / 4) % 2 === 0 ? "arabic" : "mixed",
    wording: Math.floor(sourceIndex / 8) % 2 === 0 ? "first" : "second",
  };
}

const axes: readonly Axis[] = ["x", "y", "z"];
function formatting(style: ArabicStyle) {
  const choose = (msa: string, palestinian: string) => style.register === "msa" ? msa : palestinian;
  const wording = (first: string, second: string) => style.wording === "first" ? first : second;
  const n = (value: number) => style.numerals === "western" ? String(value) :
    String(value).replace(/[0-9]/g, digit => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]).replace(".", "٫");
  const mm = (value: number) => `${n(value)} ${style.notation === "mixed" ? "mm" : "مم"}`;
  const angle = (value: number) => `${n(value)} ${style.notation === "mixed" ? "deg" : "درجة"}`;
  const axis = (name: Axis) => style.notation === "mixed" ? name.toUpperCase() : { x: "س", y: "ص", z: "ع" }[name];
  const xyz = (values: Triple, renderer: (value: number) => string) =>
    axes.map((name, i) => `${axis(name)} = ${renderer(values[i])}`).join("، ");
  return { choose, wording, n, mm, angle, axis, xyz };
}
type Format = ReturnType<typeof formatting>;
type Step<Type extends AIPlanStep["type"]> = Extract<AIPlanStep, { type: Type }>;
type Transform = Step<"translate" | "rotate" | "scale">;

function stepOf<Type extends AIPlanStep["type"]>(
  steps: readonly AIPlanStep[], index: number, type: Type,
): Step<Type> {
  const value = steps[index];
  if (value?.type !== type) throw new Error(`Expected ${type} at recipe step ${index + 1}.`);
  return value as Step<Type>;
}

function primitiveOf<Kind extends Primitive["kind"]>(primitive: Primitive, kind: Kind): Primitive & { kind: Kind } {
  if (primitive.kind !== kind) throw new Error(`Expected recipe primitive ${kind}.`);
  return primitive as Primitive & { kind: Kind };
}

function boxText(box: Extract<Primitive, { kind: "cuboid" }>, f: Format): string {
  const { mm, wording } = f;
  return wording(
    `عرضه ${mm(box.width)} وارتفاعه ${mm(box.height)} وعمقه ${mm(box.depth)}`,
    `بعرض ${mm(box.width)} وارتفاع ${mm(box.height)} وعمق ${mm(box.depth)}`,
  );
}

function primitiveText(primitive: Primitive, f: Format): string {
  const { choose, wording, n, mm } = f;
  switch (primitive.kind) {
    case "cube":
      return `${choose("مكعّبًا", "مكعّب")} ${wording(`طول ضلعه ${mm(primitive.size)}`, `بأضلاع طول كلّ منها ${mm(primitive.size)}`)}`;
    case "cuboid":
      return `${choose(wording("صندوقًا مستطيلًا", "متوازي مستطيلات"), "صندوق مستطيل")} ${boxText(primitive, f)}`;
    case "cylinder":
    case "cone": {
      const kind = primitive.kind === "cylinder" ? "أسطوانة" : choose("مخروطًا", "مخروط");
      const dimensions = primitive.kind === "cylinder"
        ? `ارتفاعها ${mm(primitive.height)} ونصف قطرها ${mm(primitive.radius)}`
        : `ارتفاعه ${mm(primitive.height)} ونصف قطر قاعدته ${mm(primitive.radius)}`;
      return `${kind} ${dimensions}، ${wording("وبعدد مقاطع شعاعية يساوي", "وعدد أضلاع القاعدة")} ${n(primitive.segments)}`;
    }
    case "sphere":
      return `كرة قطرها ${mm(primitive.radius * 2)}، ${wording("بتقسيمات حول المحيط عددها", "بتقسيمات أفقية عددها")} ${n(primitive.widthSegments)} و${wording("تقسيمات من قطب إلى قطب عددها", "تقسيمات بين القطبين عددها")} ${n(primitive.heightSegments)}`;
    case "pyramid":
      return `${choose("هرمًا", "هرم")} ارتفاعه ${mm(primitive.height)}، عدد أضلاع قاعدته ${n(primitive.sides)}، ونصف قطر الدائرة المحيطة بقاعدته ${mm(primitive.radius)}`;
  }
}

function createText(primitive: Primitive, f: Format): string {
  return `${f.choose(f.wording("أنشئ", "أضف"), f.wording("اعمل", "بدي"))} ${primitiveText(primitive, f)}`;
}

function transformText(step: Transform, subject: string, f: Format): string {
  const { choose, wording, xyz, mm, n, angle, axis } = f;
  switch (step.type) {
    case "translate":
      return wording(
        `${choose("أزح", "حرّك")} ${subject} وفق الإزاحات التالية: ${xyz(step.offset, mm)}.`,
        `${choose("انقل", "زحزح")} ${subject} ${choose("بهذه الإزاحات", "بهالإزاحات")}: ${xyz(step.offset, mm)}.`,
      );
    case "rotate":
      return wording(
        `${choose("أدر", "لفّ")} ${subject} بزاوية ${angle(step.angle)} حول المحور ${axis(step.axis)} المارّ بمركز المجسّم.`,
        `${choose("أدر", "دوّر")} ${subject} حول محور ${axis(step.axis)} عبر المركز، بزاوية ${angle(step.angle)}.`,
      );
    case "scale": {
      const anchor = step.anchor === "base" ? "قاعدته" : "مركزه";
      return wording(
        `${choose("غيّر أبعاد", "غيّر قياس")} ${subject} مع تثبيت ${anchor}، بمعاملات التحجيم ${xyz(step.factors, n)}.`,
        `${choose("حجّم", "عدّل قياس")} ${subject} حسب المعاملات ${xyz(step.factors, n)}، ${choose("ولتكن", "وخلّي")} نقطة التثبيت عند ${anchor}.`,
      );
    }
  }
}

function overlappingBoxes(box: Extract<Primitive, { kind: "cuboid" }>, shift: number,
  operation: Step<"boolean">["operation"], f: Format): string {
  const { choose, wording, axis, mm } = f;
  const placement = wording(
    `${choose("أنشئ صندوقين مستطيلين", "اعمل صندوقين مستطيلين")}، كل واحد منهما ${boxText(box, f)}. ${choose("أبقِ", "خلّي")} مركز الأول عند نقطة الأصل، ${choose("وأزح", "وحرّك")} الثاني ${mm(shift)} في الاتجاه الموجب للمحور ${axis("x")}.`,
    `${choose("ابدأ", "بلّش")} بصندوق مستطيل مركزه عند نقطة الأصل، ${boxText(box, f)}. ${choose("أنشئ نسخة مطابقة، ثم حرّكها", "اعمل واحد زيه وبعدين حرّكه")} ${mm(shift)} باتجاه +${axis("x")}.`,
  );
  const operations = {
    union: choose(wording("وحّد الصندوقين في مجسّم واحد.", "خذ اتحاد الصندوقين."), "ادمج الصندوقين مع بعض بمجسّم واحد."),
    intersection: choose(wording("احتفظ بتقاطع الصندوقين فقط.", "أبقِ فقط الجزء الذي يتداخل فيه الصندوقان."), "خلّي بس الجزء المشترك بين الصندوقين."),
    difference: choose(wording("اطرح الصندوق الثاني من الأول.", "خذ الفرق بطرح الصندوق المُزاح من الصندوق المتمركز عند نقطة الأصل."), "قصّ مكان الصندوق الثاني من الأول."),
  };
  return `${placement} ${operations[operation]}`;
}

function hollowCylinder(example: Example, steps: readonly AIPlanStep[], f: Format): string {
  const { choose, wording, n, mm } = f;
  const outer = primitiveOf(stepOf(steps, 0, "create").primitive, "cylinder");
  const bore = primitiveOf(stepOf(steps, 1, "create").primitive, "cylinder");
  const diameter = example.instruction.startsWith("Hollow out");
  const hole = diameter ? `قطره ${mm(2 * bore.radius)}` : `نصف قطره ${mm(bore.radius)}`;
  return wording(
    `${choose("أنشئ", "اعمل")} أنبوباً مفتوح الطرفين، ارتفاعه ${mm(outer.height)} ونصف قطره الخارجي ${mm(outer.radius)}. ${choose("أفرغ وسطه بثقب نافذ", "فرّغ نصّه بثقب نافذ")} ${hole} على محور الأنبوب نفسه. ${choose("استخدم", "استعمل")} ${n(outer.segments)} مقاطع شعاعية لكلتا الأسطوانتين.`,
    `${choose("ابدأ", "بلّش")} بأسطوانة ارتفاعها ${mm(outer.height)} ونصف قطرها الخارجي ${mm(outer.radius)}، ثم ${choose("اثقبها", "خرّمها")} بطولها عبر مركزها ليكون فيها ثقب ${hole}. ${choose("اضبط", "خلّي")} عدد المقاطع الشعاعية في الأسطوانة الخارجية والقاطع على ${n(bore.segments)}.`,
  );
}

function drilledBlock(example: Example, steps: readonly AIPlanStep[], f: Format): string {
  const { choose, wording, mm, n, axis } = f;
  const box = primitiveOf(stepOf(steps, 0, "create").primitive, "cuboid");
  const drill = primitiveOf(stepOf(steps, 1, "create").primitive, "cylinder");
  const [x, , z] = stepOf(steps, 2, "translate").offset;
  const location = x === 0 ? choose("في مركز الوجه العلوي", "بنصّ الوجه العلوي") :
    `عند ${axis("x")} = ${mm(x)} و${axis("z")} = ${mm(z)}`;
  const bore = example.instruction.startsWith("Build a block") ? `قطره ${mm(drill.radius * 2)}` :
    `نصف قطره ${mm(drill.radius)}`;
  return `${choose("ابدأ", "بلّش")} بصندوق مستطيل عند نقطة الأصل، ${boxText(box, f)}. ${choose("احفر", "خرّم")} ${wording("ثقباً نافذاً", "من الوجه العلوي إلى السفلي لعمل ثقب")} ${bore} ${location}، بقاطع أسطواني على المحور ${axis("y")} بعدد مقاطع شعاعية يساوي ${n(drill.segments)}.`;
}

function plateWithHoles(example: Example, steps: readonly AIPlanStep[], f: Format): string {
  const { choose, wording, n, mm, axis } = f;
  const plate = primitiveOf(stepOf(steps, 0, "create").primitive, "cuboid");
  const drill = primitiveOf(stepOf(steps, 1, "create").primitive, "cylinder");
  const count = (steps.length - 1) / 3;
  if (count !== 2 && count !== 3) throw new Error("Expected a plate with two or three drill passes.");
  const centers = Array.from({ length: count }, (_, i) => stepOf(steps, 2 + 3 * i, "translate").offset[0]);
  const spacing = centers[1] - centers[0];
  const bySpacing = example.instruction.startsWith("Drill ");
  const holes = bySpacing ? `قطر كلّ واحد منها ${mm(2 * drill.radius)}` : `نصف قطر كلّ واحد منها ${mm(drill.radius)}`;
  const pattern = bySpacing ?
    `${choose("رتّبها", "رتّبهم")} بتناظر حول مركز الصفيحة على خط المحور ${axis("x")} عند ${axis("z")} = ${mm(0)}، واترك ${mm(spacing)} بين كل مركزين متجاورين.` :
    `${choose("اجعل", "خلّي")} مراكزها على ${axis("x")} بالترتيب (${centers.map(mm).join("، ")})، وعند ${axis("z")} = ${mm(0)}.`;
  return `${choose(wording("أنشئ صفيحة", "ابدأ بصفيحة"), wording("اعمل صفيحة", "بدي صفيحة"))} متمركزة عند الأصل، عرضها ${mm(plate.width)} وعمقها ${mm(plate.depth)} وسماكتها ${mm(plate.height)}. ${choose("احفر", "خرّم")} فيها ثقوباً نافذة على المحور ${axis("y")}، عددها ${n(count)}، و${holes}. ${pattern} ${choose("استخدم", "استعمل")} ${n(drill.segments)} مقاطع شعاعية لكل ثقب.`;
}

function raisedMount(example: Example, steps: readonly AIPlanStep[], f: Format): string {
  const { choose, wording, mm, n, axis } = f;
  const base = primitiveOf(stepOf(steps, 0, "create").primitive, "cuboid");
  const pad = primitiveOf(stepOf(steps, 1, "create").primitive, "cuboid");
  const drill = primitiveOf(stepOf(steps, 4, "create").primitive, "cylinder");
  const [, offsetY] = stepOf(steps, 2, "translate").offset;
  const overlap = base.height / 2 - (offsetY - pad.height / 2);
  const rise = pad.height - overlap;
  const byRise = example.instruction.startsWith("Build a raised mount");
  const position = byRise ?
    `${choose("يرتفع", "يطلع")} ${mm(rise)} فوق سطح القاعدة ويتداخل معها بمقدار ${mm(overlap)}` :
    `يكون ارتفاعه ${mm(pad.height)} ووجهه السفلي أسفل سطح القاعدة العلوي بمقدار ${mm(overlap)}`;
  const hole = byRise ? `نصف قطره ${mm(drill.radius)}` : `قطره ${mm(2 * drill.radius)}`;
  return `${choose(wording("اصنع حاملاً مرتفعاً.", "أريد قاعدة تثبيت بمستويين."), wording("اعمل حامل مرتفع.", "بدي قاعدة تثبيت على مستويين."))} ${choose("ابدأ", "بلّش")} بصفيحة قاعدة متمركزة، عرضها ${mm(base.width)} وعمقها ${mm(base.depth)} وسماكتها ${mm(base.height)} على المحور ${axis("y")}. ${choose("أضف", "حطّ")} بروزاً مستطيلاً فوق مركزها، عرضه ${mm(pad.width)} وعمقه ${mm(pad.depth)}، وضعه بحيث ${position}، ثم ${choose("ادمج القطعتين", "ادمج القطعتين مع بعض")}. بعدها ${choose("احفر", "خرّم")} في المركز ثقباً نافذاً عبر المستويين على المحور ${axis("y")}، ${hole}، بقاطع أسطواني عدد مقاطعه الشعاعية ${n(drill.segments)}.`;
}

type DialogueTemplate = {
  source: RegExp;
  instruction: (f: Format, dimensions: number[]) => string;
  response: (f: Format) => string;
};

const clarifications: Record<string, DialogueTemplate> = {
  "How deep should the box be in millimeters?": {
    source: /^Add a box (\d+) mm wide and (\d+) mm high\.$/,
    instruction: (f, [w, h]) => `${f.choose(f.wording("أضف", "أنشئ"), f.wording("اعمل", "بدي"))} صندوقاً عرضه ${f.mm(w)} وارتفاعه ${f.mm(h)}.`,
    response: f => f.choose("ما العمق المطلوب للصندوق بالمليمتر؟", "قدّيش بدّك يكون عمق الصندوق بالمليمتر؟"),
  },
  "What height should the cylinder have in millimeters?": {
    source: /^I need a cylinder with a (\d+) mm diameter and eight sides\.$/,
    instruction: (f, [d]) => `${f.choose(f.wording("أريد", "أنشئ"), f.wording("بدي", "اعمل"))} أسطوانة قطرها ${f.mm(d)}، وقاعدتها ذات ${f.n(8)} أضلاع.`,
    response: f => f.choose("ما الارتفاع المطلوب للأسطوانة بالمليمتر؟", "قدّيش بدّك يكون ارتفاع الأسطوانة بالمليمتر؟"),
  },
  "What diameter should the centered hole have?": {
    source: /^Make a (\d+) mm square plate 5 mm thick with one centered hole through it\.$/,
    instruction: (f, [s]) => `${f.choose(f.wording("أنشئ", "اصنع"), f.wording("اعمل", "بدي"))} صفيحة مربعة طول ضلعها ${f.mm(s)} وسماكتها ${f.mm(5)}، وفي وسطها ثقب نافذ واحد.`,
    response: f => f.choose("ما القطر المطلوب للثقب النافذ في المركز؟", "قدّيش بدّك يكون قطر الثقب اللي بالنصّ؟"),
  },
  "Should I rotate the cuboid about X, Y, or Z?": {
    source: /^Make a (\d+) mm long cuboid, 12 mm tall and 10 mm deep, then turn it 45 degrees\.$/,
    instruction: (f, [l]) => `${f.choose(f.wording("أنشئ", "اصنع"), f.wording("اعمل", "بدي"))} صندوقاً مستطيلاً طوله ${f.mm(l)} وارتفاعه ${f.mm(12)} وعمقه ${f.mm(10)}، ثم ${f.choose("أدره", "لفّه")} بزاوية ${f.angle(45)}.`,
    response: f => `${f.choose("حول أي محور تريد تدوير الصندوق:", "حول أي محور بدّك ألفّ الصندوق:")} ${f.axis("x")} أم ${f.axis("y")} أم ${f.axis("z")}؟`,
  },
  "How many sides should the pyramid base have?": {
    source: /^Build a regular pyramid (\d+) mm tall with a 10 mm base circumradius\.$/,
    instruction: (f, [h]) => `${f.choose(f.wording("أنشئ", "ابنِ"), f.wording("اعمل", "بدي"))} هرماً منتظماً ارتفاعه ${f.mm(h)} ونصف قطر الدائرة المحيطة بقاعدته ${f.mm(10)}.`,
    response: f => f.choose("كم ضلعاً تريد لقاعدة الهرم؟", "كم ضلع بدّك يكون بقاعدة الهرم؟"),
  },
  "How many holes should the row have, how far apart should they be, and what are the plate's depth and thickness?": {
    source: /^Put a symmetric row of 4 mm diameter through-holes in a (\d+) mm wide plate\.$/,
    instruction: (f, [w]) => `${f.choose(f.wording("أضف", "وزّع"), f.wording("اعمل", "حطّ"))} صفّاً متناظراً من الثقوب النافذة، قطر كلّ ثقب ${f.mm(4)}، في صفيحة عرضها ${f.mm(w)}.`,
    response: f => f.choose(
      "كم ثقباً تريد في الصف، وما المسافة بين مراكز الثقوب المتجاورة، وما عمق الصفيحة وسماكتها؟",
      "كم ثقب بدّك بالصفّ؟ وقدّيش المسافة بين مراكزهم، وقدّيش عمق الصفيحة وسماكتها؟",
    ),
  },
};

const unsupported: Record<string, DialogueTemplate> = {
  "This CAD plan interface has no edge fillet operation.": {
    source: /^Create a (\d+) mm cube and apply a 2 mm constant-radius fillet to every edge\.$/,
    instruction: (f, [s]) => `${f.choose(f.wording("أنشئ", "اصنع"), f.wording("اعمل", "بدي"))} مكعّباً طول ضلعه ${f.mm(s)} ودوّر جميع حوافه بنصف قطر ثابت مقداره ${f.mm(2)}.`,
    response: f => f.choose("واجهة أوامر التصميم الحالية لا تدعم تدوير الحواف.", "واجهة أوامر التصميم هاي ما بتدعم تدوير الحواف."),
  },
  "This CAD plan interface has no helical thread or sweep operation.": {
    source: /^Cut a standard helical screw thread along a (\d+) mm shaft\.$/,
    instruction: (f, [l]) => `${f.choose(f.wording("اقطع", "شكّل"), f.wording("اعمل", "بدي"))} سنّاً لولبياً حلزونياً قياسياً على طول عمود طوله ${f.mm(l)}.`,
    response: f => f.choose("واجهة أوامر التصميم الحالية لا تدعم اللولبة الحلزونية أو سحب مقطع على مسار.", "واجهة أوامر التصميم هاي ما فيها لولبة حلزونية أو سحب مقطع على مسار."),
  },
  "A torus is outside the supported primitive set.": {
    source: /^Add one smooth torus primitive with a major diameter of (\d+) mm and a tube diameter of 6 mm\.$/,
    instruction: (f, [d]) => `${f.choose(f.wording("أضف", "أنشئ"), f.wording("اعمل", "بدي"))} مجسّماً حلقياً أملس واحداً (طارة)، قطره الرئيسي ${f.mm(d)} وقطر مقطعه الأنبوبي ${f.mm(6)}.`,
    response: f => f.choose("الطارة خارج مجموعة المجسّمات الأولية المدعومة.", "الطارة مش من المجسّمات الأساسية اللي بيدعمها النظام."),
  },
  "This CAD plan interface has no local file import operation.": {
    source: /^Import my local OBJ mesh and scale it to (\d+) mm wide\.$/,
    instruction: (f, [w]) => `${f.choose(f.wording("استورد شبكة المجسّم المحلية لديّ", "افتح ملف شبكة المجسّم المحلي لديّ"), f.wording("استورد ملف المجسّم اللي عندي على الجهاز", "افتح ملف الشبكة اللي عندي على الجهاز"))} بصيغة OBJ، ثم ${f.choose("غيّر حجمها ليصبح عرضها", "خلّي عرض المجسّم يصير")} ${f.mm(w)}.`,
    response: f => f.choose("واجهة أوامر التصميم الحالية لا تدعم استيراد الملفات المحلية.", "واجهة أوامر التصميم هاي ما بتدعم استيراد ملفات من الجهاز."),
  },
  "This CAD plan interface has no STEP export operation.": {
    source: /^Build a (\d+) mm cube and export the result as STEP\.$/,
    instruction: (f, [s]) => `${f.choose(f.wording("ابنِ", "أنشئ"), f.wording("اعمل", "بدي"))} مكعّباً طول ضلعه ${f.mm(s)}، و${f.choose("صدّر الناتج", "طلّع النتيجة")} بصيغة STEP.`,
    response: f => f.choose("واجهة أوامر التصميم الحالية لا تدعم التصدير بصيغة STEP.", "واجهة أوامر التصميم هاي ما بتدعم التصدير بصيغة STEP."),
  },
  "This CAD plan interface does not run structural simulations.": {
    source: /^Run a structural stress simulation on a (\d+) mm long bracket\.$/,
    instruction: (f, [l]) => `${f.choose(f.wording("شغّل", "أجرِ"), f.wording("اعمل", "بدي"))} محاكاة للإجهاد الإنشائي على دعامة طولها ${f.mm(l)}.`,
    response: f => f.choose("واجهة أوامر التصميم الحالية لا تُجري محاكاة إنشائية.", "واجهة أوامر التصميم هاي ما بتشغّل محاكاة إنشائية."),
  },
};

function dialogue(example: Example, f: Format): { instruction: string; output: AIPlan } {
  const { output } = example;
  if (output.status === "ok") throw new Error("Expected a text response recipe.");
  const template = output.status === "clarify" ? clarifications[output.question] : unsupported[output.reason];
  const match = template?.source.exec(example.instruction);
  if (!match) throw new Error(`No Arabic dialogue template for: ${example.instruction}`);
  const instruction = template.instruction(f, match.slice(1).map(Number));
  const response = template.response(f);
  return {
    instruction,
    output: output.status === "clarify" ? { status: "clarify", question: response } : { status: "unsupported", reason: response },
  };
}

function isTransform(step: AIPlanStep): step is Transform {
  return step.type === "translate" || step.type === "rotate" || step.type === "scale";
}

function construction(example: Example, steps: readonly AIPlanStep[], f: Format): [Family, string] {
  const final = steps.at(-1)!;
  if (isTransform(final)) {
    if (steps.length === 1) {
      const object = example.scene.objects.find(({ id }) => id === final.id);
      if (!object) throw new Error(`Missing existing object ${final.id}.`);
      return ["existingObject", transformText(final, `المجسّم «${object.name}»`, f)];
    }
    const shape = stepOf(steps, 0, "create").primitive;
    const target = shape.kind === "cylinder" ? "الأسطوانة" : "الصندوق";
    const transform = transformText(final, target, f);
    return [final.type, `${createText(shape, f)}. ${f.choose("ثم", "بعدين")} ${transform}`];
  }
  const start = stepOf(steps, 0, "create");
  if (final.type === "create" && steps.length === 1) {
    const origin = example.instruction.endsWith("centered at the origin.") ?
      f.choose("، على أن يكون مركز المجسّم عند نقطة الأصل", "، وخلي المركز عند نقطة الأصل") : "";
    return [start.primitive.kind, `${createText(start.primitive, f)}${origin}.`];
  }

  if (final.type !== "boolean") throw new Error(`No Arabic construction recipe for ${example.instruction}`);
  const second = stepOf(steps, 1, "create");
  if (start.as === "outer") return ["hollowCylinder", hollowCylinder(example, steps, f)];
  if (start.as === "base") return ["multiStepMount", raisedMount(example, steps, f)];
  if (second.as === "drill") return ["drilledBlock", drilledBlock(example, steps, f)];
  if (second.as === "drill1") return ["plateWithHoles", plateWithHoles(example, steps, f)];
  if (second.as === "second") {
    const box = primitiveOf(start.primitive, "cuboid");
    return [final.operation, overlappingBoxes(box, stepOf(steps, 2, "translate").offset[0], final.operation, f)];
  }
  throw new Error(`No Arabic Boolean template for: ${example.instruction}`);
}

export function renderArabic(example: Example, style: ArabicStyle): { family: Family; example: Example } {
  const f = formatting(style);
  const written = (instruction: string) => style.register === "msa" ? instruction :
    instruction.replace(/(?:اً|ًا)(?=[ .،؟]|$)/gu, "");
  if (example.output.status !== "ok") {
    const translated = dialogue(example, f);
    return { family: example.output.status, example: { ...example, ...translated, instruction: written(translated.instruction) } };
  }
  const [family, instruction] = construction(example, example.output.steps, f);
  return { family, example: { ...example, instruction: written(instruction) } };
}
