---
title: שדרוגים
description: נעילת גרסה, מעבר לגרסה חדשה, ומה זה מסך השחזור כשגרסה משנה את מבנה מסד הנתונים.
sidebar: { order: 5 }
sources: [public:docs-site/src/content/docs/getting-started/upgrades.md, public:docs/quickstart.md, public:docs/plugins/install.md, closed:docs/areas/platform/deploy.md, closed:docs/areas/platform/recovery.md]
verified: v13.0.0
---

קודם גיבוי: [עותק מחוץ למחשב](../backups/#עותק-מחוץ-למחשב).

## נעילת גרסה

`ghcr.io/nisan-tagar/goaldy:latest` עוקבת אחרי כל גרסה. כדי להישאר על אחת, החליפו את `latest` בתגית מתוך [הגרסאות](https://github.com/nisan-tagar/goaldy/releases). ההערות של כל גרסה אומרות מה השתנה.

## מעבר לגרסה חדשה

עם Compose:

```bash
docker compose pull && docker compose up -d
```

עם `docker run`: עצרו ומחקו את הקונטיינר `goaldy`, והריצו שוב את [פקודת ההתקנה](../install/#פקודה-אחת) עם התגית החדשה. ה־volume שומר על הפנקס.

## מסך השחזור

כשגרסה משנה את מבנה מסד הנתונים, ההפעלה הראשונה שלה פותחת את `/recovery` במקום האפליקציה. שום דבר לא מומר במקום ושום דבר לא נמחק.

1. המסך מציג את הקובץ ואת שתי הגרסאות.
2. הזינו את אסימון השחזור. השרת מדפיס אותו ליומן פעם אחת, כמו את אסימון ההגדרה:

   ```bash
   docker compose logs goaldy | grep -A1 "Recovery token"
   ```

   עם `docker run`, קראו את `docker logs goaldy` באותה דרך.
3. בחרו אחת:
   - **לשמור הכול**: חברים, הגדרות והפנקס כולו. הבחירה הרגילה.
   - **לשמור חברים והגדרות**: אותו דבר בלי הפנקס; אחר כך משחזרים גיבוי או מייבאים.
   - **להתחיל מאפס**: כלום; הצעד הבא הוא `/setup`.

הקובץ הישן נשאר ליד החדש, בשם `goaldy.v<old>-incompatible-<timestamp>.db`. כולם מתחברים מחדש. היסטוריית הביטולים והייבוא לא עוברת.

:::note[לחזור אחורה]
עצרו את הקונטיינר, העבירו (`mv`) את הקובץ ששמו שונה חזרה לשם `goaldy.db` בתוך ה־volume, והריצו את תגית האימג' הקודמת.
:::

## עם תוספים או שכבת הדפדפן

`docker compose pull` מעדכן את מארח התוספים יחד עם Goaldy. שכבת הדפדפן נבנית אצלכם, אז בנו אותה מחדש אחרי כל עדכון: [שכבת הדפדפן](../browser-layer/).
