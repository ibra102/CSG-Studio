# Arabic examples for manual review

These examples are verbatim pairs from the JSONL files. The source line is the row in the original English split. The Arabic line is the row in the bilingual file. Executable examples keep the same scene and plan in both languages.

## Primitive creation

### Cube

Train source line 237 · Bilingual Arabic line 474 · Modern Standard Arabic · Western numerals · mixed notation

**English**  Create a cube with 32 mm edges.

**Arabic**  أضف مكعّبًا بأضلاع طول كلّ منها 32 mm.

### Cuboid

Validation source line 131 · Bilingual Arabic line 262 · Modern Standard Arabic · Arabic-Indic numerals · Arabic notation

**English**  Add a rectangular box 84 mm wide, 23 mm tall and 51 mm deep.

**Arabic**  أنشئ صندوقًا مستطيلًا عرضه ٨٤ مم وارتفاعه ٢٣ مم وعمقه ٥١ مم.

### Cylinder

Train source line 14 · Bilingual Arabic line 28 · Palestinian Arabic · Western numerals · mixed notation

**English**  Add a cylinder 89 mm tall with a 16 mm radius and 8 base segments.

**Arabic**  بدي أسطوانة ارتفاعها 89 mm ونصف قطرها 16 mm، وعدد أضلاع القاعدة 8.

### Cone

Validation source line 64 · Bilingual Arabic line 128 · Palestinian Arabic · Arabic-Indic numerals · mixed notation

**English**  Create a cone 85 mm tall with a 26 mm radius and 16 base segments.

**Arabic**  بدي مخروط ارتفاعه ٨٥ mm ونصف قطر قاعدته ٢٦ mm، وعدد أضلاع القاعدة ١٦.

### Sphere

Train source line 5 · Bilingual Arabic line 10 · Modern Standard Arabic · Western numerals · mixed notation

**English**  Create a 64 mm diameter sphere with 8 segments around and 4 from pole to pole.

**Arabic**  أنشئ كرة قطرها 64 mm، بتقسيمات حول المحيط عددها 8 وتقسيمات من قطب إلى قطب عددها 4.

### Pyramid

Validation source line 47 · Bilingual Arabic line 94 · Modern Standard Arabic · Arabic-Indic numerals · mixed notation

**English**  I need a 3-sided pyramid 52 mm tall with a 37 mm base circumradius, centered at the origin.

**Arabic**  أضف هرمًا ارتفاعه ٥٢ mm، عدد أضلاع قاعدته ٣، ونصف قطر الدائرة المحيطة بقاعدته ٣٧ mm، على أن يكون مركز المجسّم عند نقطة الأصل.

## Transforms and existing objects

### Signed translation

Train source line 2 · Bilingual Arabic line 4 · Palestinian Arabic · Western numerals · Arabic notation

**English**  Start with a box 51 mm wide, 8 mm tall and 31 mm deep. Shift the box using these XYZ offsets in millimeters (-33, 22, -31).

**Arabic**  اعمل صندوق مستطيل عرضه 51 مم وارتفاعه 8 مم وعمقه 31 مم. بعدين حرّك الصندوق وفق الإزاحات التالية: س = -33 مم، ص = 22 مم، ع = -31 مم.

### Negative rotation on the Z axis

Validation source line 148 · Bilingual Arabic line 296 · Palestinian Arabic · Arabic-Indic numerals · Arabic notation

**English**  Start with a box 62 mm wide, 42 mm tall and 52 mm deep. Rotate the box -90 degrees about the Z axis through its center.

**Arabic**  اعمل صندوق مستطيل عرضه ٦٢ مم وارتفاعه ٤٢ مم وعمقه ٥٢ مم. بعدين لفّ الصندوق بزاوية -٩٠ درجة حول المحور ع المارّ بمركز المجسّم.

### Rotation of a named object

Train source line 522 · Bilingual Arabic line 1044 · Palestinian Arabic · Western numerals · Arabic notation

**English**  Give the existing Insert a 60-degree turn around its center on Y.

**Arabic**  دوّر المجسّم «Insert» حول محور ص عبر المركز، بزاوية 60 درجة.

### Signed scaling of an existing object with its base fixed

Train source line 188 · Bilingual Arabic line 376 · Palestinian Arabic · Arabic-Indic numerals · Arabic notation

**English**  Resize the existing Insert from its base by factors (-2, 0.75, 2) along X, Y, Z respectively.

**Arabic**  عدّل قياس المجسّم «Insert» حسب المعاملات س = -٢، ص = ٠٫٧٥، ع = ٢، وخلّي نقطة التثبيت عند قاعدته.

## Booleans and multi-step constructions

### Union

Validation source line 19 · Bilingual Arabic line 38 · Modern Standard Arabic · Arabic-Indic numerals · Arabic notation

**English**  Make two boxes, each 24 mm wide, 11 mm tall and 33 mm deep. Leave the first centered at the origin and move the second 11 mm in +X. Keep the combined volume of the two boxes.

**Arabic**  أنشئ صندوقين مستطيلين، كل واحد منهما عرضه ٢٤ مم وارتفاعه ١١ مم وعمقه ٣٣ مم. أبقِ مركز الأول عند نقطة الأصل، وأزح الثاني ١١ مم في الاتجاه الموجب للمحور س. وحّد الصندوقين في مجسّم واحد.

### Intersection

Train source line 18 · Bilingual Arabic line 36 · Palestinian Arabic · Western numerals · Arabic notation

**English**  Make two boxes, each 13 mm wide, 45 mm tall and 34 mm deep. Leave the first centered at the origin and move the second 9 mm in +X. Return the solid where the two boxes overlap.

**Arabic**  اعمل صندوقين مستطيلين، كل واحد منهما عرضه 13 مم وارتفاعه 45 مم وعمقه 34 مم. خلّي مركز الأول عند نقطة الأصل، وحرّك الثاني 9 مم في الاتجاه الموجب للمحور س. خلّي بس الجزء المشترك بين الصندوقين.

### Ordered difference

Validation source line 16 · Bilingual Arabic line 32 · Palestinian Arabic · Arabic-Indic numerals · mixed notation

**English**  Make two boxes, each 43 mm wide, 11 mm tall and 11 mm deep. Leave the first centered at the origin and move the second 33 mm in +X. Cut the second box from the first.

**Arabic**  بلّش بصندوق مستطيل مركزه عند نقطة الأصل، بعرض ٤٣ mm وارتفاع ١١ mm وعمق ١١ mm. اعمل واحد زيه وبعدين حرّكه ٣٣ mm باتجاه +X. قصّ مكان الصندوق الثاني من الأول.

### Concentric tube

Train source line 37 · Bilingual Arabic line 74 · Modern Standard Arabic · Western numerals · mixed notation

**English**  Make an open-ended tube 27 mm tall with an outside radius of 36 mm and a bore radius of 12 mm. Use eight segments on both cylinders.

**Arabic**  أنشئ أنبوباً مفتوح الطرفين، ارتفاعه 27 mm ونصف قطره الخارجي 36 mm. أفرغ وسطه بثقب نافذ نصف قطره 12 mm على محور الأنبوب نفسه. استخدم 8 مقاطع شعاعية لكلتا الأسطوانتين.

### Offset through-hole

Validation source line 15 · Bilingual Arabic line 30 · Modern Standard Arabic · Arabic-Indic numerals · mixed notation

**English**  Build a block 52 mm wide, 28 mm tall and 29 mm deep and drill a 8 mm diameter through-hole at X = 1 mm and Z = 0. Use an eight-segment drill along Y.

**Arabic**  ابدأ بصندوق مستطيل عند نقطة الأصل، بعرض ٥٢ mm وارتفاع ٢٨ mm وعمق ٢٩ mm. احفر من الوجه العلوي إلى السفلي لعمل ثقب قطره ٨ mm عند X = ١ mm وZ = ٠ mm، بقاطع أسطواني على المحور Y بعدد مقاطع شعاعية يساوي ٨.

### Symmetric plate bores

Train source line 58 · Bilingual Arabic line 116 · Palestinian Arabic · Western numerals · Arabic notation

**English**  Drill 2 through-holes along Y, arranged on the X centerline of a centered plate 66 mm wide, 24 mm deep and 6 mm thick in Y. Space them 19 mm apart symmetrically, use 10 mm diameter, and cut through with eight-segment cylinders.

**Arabic**  بدي صفيحة متمركزة عند الأصل، عرضها 66 مم وعمقها 24 مم وسماكتها 6 مم. خرّم فيها ثقوب نافذة على المحور ص، عددها 2، وقطر كلّ واحد منها 10 مم. رتّبهم بتناظر حول مركز الصفيحة على خط المحور س عند ع = 0 مم، واترك 19 مم بين كل مركزين متجاورين. استعمل 8 مقاطع شعاعية لكل ثقب.

### Raised mounting block

Validation source line 8 · Bilingual Arabic line 16 · Palestinian Arabic · Arabic-Indic numerals · mixed notation

**English**  Build a raised mount. Start with a 48 by 42 mm plate 5 mm thick. Fuse a centered 18 by 15 mm pad that rises 5 mm above the top and overlaps the plate by 2 mm. Drill a centered Y-axis through-hole of radius 4 mm using eight segments.

**Arabic**  اعمل حامل مرتفع. بلّش بصفيحة قاعدة متمركزة، عرضها ٤٨ mm وعمقها ٤٢ mm وسماكتها ٥ mm على المحور Y. حطّ بروز مستطيل فوق مركزها، عرضه ١٨ mm وعمقه ١٥ mm، وضعه بحيث يطلع ٥ mm فوق سطح القاعدة ويتداخل معها بمقدار ٢ mm، ثم ادمج القطعتين مع بعض. بعدها خرّم في المركز ثقب نافذ عبر المستويين على المحور Y، نصف قطره ٤ mm، بقاطع أسطواني عدد مقاطعه الشعاعية ٨.

## Clarifications and unsupported requests

### Missing box depth

Validation source line 140 · Bilingual Arabic line 280 · Palestinian Arabic · Arabic-Indic numerals · Arabic notation

**English**  Add a box 66 mm wide and 69 mm high.

**Arabic**  بدي صندوق عرضه ٦٦ مم وارتفاعه ٦٩ مم.

Arabic response

```json
{"status":"clarify","question":"قدّيش بدّك يكون عمق الصندوق بالمليمتر؟"}
```

### Unsupported STEP export

Train source line 844 · Bilingual Arabic line 1688 · Palestinian Arabic · Arabic-Indic numerals · Arabic notation

**English**  Build a 71 mm cube and export the result as STEP.

**Arabic**  بدي مكعّب طول ضلعه ٧١ مم، وطلّع النتيجة بصيغة STEP.

Arabic response

```json
{"status":"unsupported","reason":"واجهة أوامر التصميم هاي ما بتدعم التصدير بصيغة STEP."}
```
