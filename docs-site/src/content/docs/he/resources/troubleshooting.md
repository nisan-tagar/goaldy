---
title: פתרון בעיות
description: אסימון ההגדרה לא מופיע, מסך השחזור בהפעלה, תיקיית תוספים שנדחית, ההדגמה שישנה.
sidebar: { order: 2 }
sources: [public:docs-site/src/content/docs/resources/troubleshooting.md, public:docs/quickstart.md, public:docs/plugins/install.md, closed:docs/areas/platform/auth.md, closed:docs/areas/platform/recovery.md]
verified: v13.0.0
---

## אסימון ההגדרה לא מופיע

האסימון מודפס כשהשרת מוכן בפעם הראשונה, פעם אחת בכל הפעלה, ורק כל עוד אין אף חבר. קראו אותו שוב:

```bash
docker logs goaldy | grep -A1 "Setup token"
```

```bash
docker compose logs goaldy | grep -A1 "Setup token"
```

- **עדיין לא הודפס דבר:** פתחו פעם אחת את `http://localhost:3000/setup` וקראו שוב את היומן. הבקשה הראשונה היא שמכינה את השרת.
- **אסימון ישן נדחה:** כל הפעלה יוצרת אסימון חדש. השתמשו בשורה החדשה ביותר.
- **כבר יש חבר:** אין יותר אסימון הגדרה. התחברו ב־`/login`. ננעלתם בחוץ: [ננעלתם בחוץ](/goaldy/docs/he/getting-started/security/#ננעלתם-בחוץ).

## כל עמוד פותח את ‎/recovery

מסד הנתונים נכתב בגרסה אחרת של Goaldy, בדרך כלל אחרי שדרוג לגרסה ששינתה את המבנה שלו. שום דבר לא שונה ולא נמחק. קראו את אסימון השחזור:

```bash
docker compose logs goaldy | grep -A1 "Recovery token"
```

עם `docker run`, קראו את `docker logs goaldy` באותה דרך. אחר כך בחרו **לשמור הכול**. התהליך כולו, והדרך חזרה, ב[שדרוגים](/goaldy/docs/he/getting-started/upgrades/#מסך-השחזור).

:::note[כרטיס אפור]
אפשרות שלא יכולה לשאת את הנתונים שלכם אומרת למה, ומציינת מה לא מתאים. האפשרות הראשונה שיכולה נבחרת בשבילכם.
:::

## מארח התוספים דוחה את התיקייה שלו

תיקיית התוספים צריכה להיות שלכם, ורק אתם יכולים לכתוב בה. המארח דוחה תיקייה:

- שאחרים יכולים לכתוב בה (‏umask ‏`002` יוצר כזו);
- שהוא לא יכול לרשום את התוכן שלה (`077`);
- ש־root הוא הבעלים שלה, כפי ש־Docker יוצר כשהתיקייה חסרה. בתור root בשרת, העבירו אותה למשתמש שלכם: `chown 1000:1000 plugins` (כל משתמש חוץ מ־root).

Docker במצב rootless, ‏Podman ו־userns-remap לא נתמכים: התיקייה נראית למארח כשל root, והוא דוחה אותה. ראו [מארח התוספים](/goaldy/docs/he/getting-started/plugin-host/).

## ההדגמה נפתחת לאט

[ההדגמה הציבורית](https://goaldy-latest-1.onrender.com) ישנה כשאף אחד לא משתמש בה. הביקור הראשון לוקח כ־40 שניות. היא לקריאה בלבד: התחברו בתור `demo@goaldy.app` עם הסיסמה `demo`.

## משהו אחר

[דיווח על תקלה](/goaldy/docs/he/resources/report-an-issue/).
