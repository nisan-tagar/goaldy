---
title: התיעוד של Goaldy
description: להתקין את Goaldy, להכניס נתונים, להוסיף תוספים ולכתוב סקריפטים מולה.
tableOfContents: false
prev: false
next: false
editUrl: false
sources: [public:docs-site/src/content/docs/index.md, public:README.md, public:docs/quickstart.md]
verified: v13.0.0
---

<p class="lead">מריצים, ממלאים, מרחיבים.</p>

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

פתחו את `http://localhost:3000/setup` והזינו את האסימון שהפקודה השנייה מדפיסה.

<ul class="sections-list">
  <li><a href="getting-started/install/"><b>תחילת עבודה</b><span>התקנה, הפעלה ראשונה, הכנסת נתונים, גיבויים</span></a></li>
  <li><a href="product/"><b>המוצר</b><span>מה כל חלק ב־Goaldy עושה, ומה לא</span></a></li>
  <li><a href="plugins/"><b>תוספים</b><span>שימוש, כתיבה וסקירה של תוספים</span></a></li>
  <li><a href="skills/"><b>מיומנויות Claude</b><span>סוכנים שמתקינים, מלווים בצעדים הראשונים, מדווחים על תקלות וכותבים תוספים</span></a></li>
  <li><a href="api/"><b>API</b><span>אסימונים, התיעוד המלא, MCP</span></a></li>
  <li><a href="roadmap/"><b>מפת דרכים</b><span>מה יצא, מה הבא, בהמשך</span></a></li>
</ul>

רק תחילת העבודה מתורגמת לעברית. שאר הדפים מוצגים באנגלית.

<ul class="plain-links">
  <li><a href="https://github.com/nisan-tagar/goaldy/releases">גרסאות</a></li>
  <li><a href="https://github.com/nisan-tagar/goaldy/issues">דיווחים</a></li>
  <li><a href="https://goaldy-latest-1.onrender.com">הדגמה חיה</a></li>
</ul>
