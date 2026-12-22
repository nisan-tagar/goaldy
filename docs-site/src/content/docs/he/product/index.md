---
title: המוצר
description: מה זה Goaldy, הכלל שהוא מציג קו במקום להמציא נתון, ומה הוא לא עושה.
sidebar: { label: סקירה, order: 1 }
sources: [public:docs-site/src/content/docs/product/index.md, closed:docs/areas/product/README.md, closed:docs/areas/product/principles.md, closed:docs/areas/product/non-goals.md, closed:docs/areas/product/vocabulary.md, closed:docs/areas/product/audience.md]
verified: v13.0.0
---

Goaldy הוא ניהול כספי משק בית שמריצים בעצמכם: קונטיינר אחד, קובץ SQLite אחד ששייך לכם, בלי ענן ובלי התחברות חיצונית. משק בית של כמה חברים חולק פנקס אחד.

## על מה הוא בנוי

- **תגיות הן הדרך היחידה לסווג.** עץ תגיות אחד שאתם בונים, בלי רשימת קטגוריות קבועה ובלי שיטת תקציב שנכפית עליכם.
- **כל נתון יודע לומר מאיפה הוא בא** וכמה הוא עדכני: תוסף, ייבוא, סוכן או היד שלכם.
- **כל מה שבבעלותכם נספר**, גם מה שאף בנק לא מראה: נדל״ן, פנסיה, יתרת חוב של הלוואה. לכל אחד שווי נכון לתאריך.
- **יותר ממטבע אחד.** כל חשבון, תנועה ושווי שומרים על המטבע שלהם; מטבע בסיס אחד משמש לסכומים.
- **עברית ואנגלית**, מימין לשמאל, במחשב או בדפדפן של הטלפון.

## קו, אף פעם לא ניחוש

כשהנתונים לא יכולים לתמוך בנתון, Goaldy מציג את שם הנתון, קו, ומה יתקן את זה. אף פעם לא מספר שנראה סביר ואף פעם לא ריק. הוא מדווח ומגדיר נתונים; הוא לא נותן ציון למשק הבית. פסק דין מופיע רק מול יעד שקבעתם, כמו מספר חודשי ההוצאות שרשת הביטחון צריכה לכסות.

## איך נתונים נכנסים

הייבוא (CSV, ‏Excel, ‏JSON, ‏QIF), בדיקת היתרות, [ה־REST API](/goaldy/docs/he/api/) ונתיב הקליטה שלו, סוכן דרך [MCP](/goaldy/docs/he/api/mcp/), [תוספים](/goaldy/docs/he/plugins/) שמסנכרנים בנקים וברוקרים, או ביד. ייבוא חוזר או סנכרון חוזר לא כותבים דבר פעמיים: [איך Goaldy מבחין בין שורות](/goaldy/docs/he/product/how-goaldy-tells-rows-apart/).

## מה הוא לא עושה

- **לא מעביר כסף.** Goaldy לא מבצע תשלום ולא העברה.
- **אין אפליקציה ייעודית לטלפון.** הוא עובד בכל דפדפן בטלפון.
- **אין התחברות חיצונית.** חברי משק הבית מתחברים עם אימייל וסיסמה, עם אימות דו־שלבי לבחירה.
- **אין תקציב מעטפות** ואין שיטה שנכפית.
- **אין פיצ'רים חברתיים או השוואה לאחרים.**
- **אין סוגי חשבונות של מדינה אחת.** קרן פנסיה או קרן השתלמות היא חשבון פנסיה כמו כל אחר.
- **אין נתון תשואה או ביצועים.** חשבון לפי שווי אומר כמה הוא שווה וכמה השתנה, בכסף, אף פעם לא כאחוז.
- **אין סיווג ב־AI.** חוקים מתייגים תנועות. העוזר או סוכן יכולים לשים תגית בשבילכם, כמו עריכה שלכם.
- **Goaldy אף פעם לא מחייב אתכם.** העוזר משתמש במפתח שלכם, והספק שלו מחייב אתכם.

## הסיור

- [חשבונות](/goaldy/docs/he/product/accounts/)
- [תנועות](/goaldy/docs/he/product/transactions/)
- [העברות](/goaldy/docs/he/product/transfers/)
- [איך Goaldy מבחין בין שורות](/goaldy/docs/he/product/how-goaldy-tells-rows-apart/)
- [מטבעות](/goaldy/docs/he/product/currencies/)
- [סקירה ודוחות](/goaldy/docs/he/product/overview-and-reports/)
- [תקציבים](/goaldy/docs/he/product/budgets/)
- [תוכנית](/goaldy/docs/he/product/plan/)
- [ייבוא וייצוא](/goaldy/docs/he/product/import-export/)
- [העוזר](/goaldy/docs/he/product/assistant/)
- [משק הבית](/goaldy/docs/he/product/household/)
- [שפות וטלפון](/goaldy/docs/he/product/languages-and-mobile/)
