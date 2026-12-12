/*
  Compiles src/content/posts/*.md into:
    - public/<slug>/index.html              one per post
    - public/blog/index.html                paginated post list, page 1
    - public/blog/page/<n>/index.html       additional pages
    - public/blog/category/<slug>/index.html per-category index

  Templates live in src/templates/{base,post,blog-index}.html.
*/
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { marked } from "marked";

const POSTS_DIR = "src/content/posts";
const COMMENTS_DIR = "src/content/comments";
const TEMPLATES_DIR = "src/templates";
const OUT = "public";
const SITE = "https://cardanode.com.au"; // production canonical; dev hosts get noindex via Worker
const PAGE_SIZE = 12;
const RELATED_COUNT = 3;

marked.setOptions({ mangle: false, headerIds: true });

// Auto-target external links: any link not starting with / or # or the
// canonical site origin gets target="_blank" + rel="noopener noreferrer".
// The CSS rule a[target="_blank"]::after appends an external-link icon.
const SITE_ORIGIN = "cardanode.com.au";

// For images: emit a <picture> with a WebP <source> if the .webp sibling
// exists on disk under src/static/. Falls back gracefully to plain <img>
// for unknown URLs (external sources etc).
marked.use({
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const isExternal =
        href &&
        !href.startsWith("/") &&
        !href.startsWith("#") &&
        !href.startsWith("mailto:") &&
        !href.includes(SITE_ORIGIN);
      const titleAttr = title ? ` title="${title.replace(/"/g, "&quot;")}"` : "";
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${href}"${titleAttr}${targetAttr}>${text}</a>`;
    },
    image({ href, title, text }) {
      const altAttr = ` alt="${escapeHtml(text || "")}"`;
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      const webpHref = pictureWebpFor(href);
      if (webpHref) {
        return `<picture>
  <source srcset="${escapeHtml(webpHref)}" type="image/webp">
  <img src="${escapeHtml(href)}"${altAttr}${titleAttr} loading="lazy" decoding="async">
</picture>`;
      }
      return `<img src="${escapeHtml(href)}"${altAttr}${titleAttr} loading="lazy" decoding="async">`;
    },
  },
});

// Resolve /images/foo.jpg → src/static/images/foo.webp on disk; if it exists,
// return /images/foo.webp (the public URL). Otherwise null (no WebP available).
// Helper for emitting a <picture> from build code (non-markdown).
function renderPicture(src, alt = "", className = "", { eager = false } = {}) {
  const webp = pictureWebpFor(src);
  const cls = className ? ` class="${className}"` : "";
  const loading = eager ? "eager" : "lazy";
  const imgAttrs = `src="${escapeHtml(src)}"${cls} alt="${escapeHtml(alt)}" loading="${loading}" decoding="async"`;
  if (webp) {
    return `<picture><source srcset="${escapeHtml(webp)}" type="image/webp"><img ${imgAttrs}></picture>`;
  }
  return `<img ${imgAttrs}>`;
}

function pictureWebpFor(href) {
  if (!href || !href.startsWith("/")) return null;
  const m = href.match(/^(.+)\.(jpe?g|png)(\?.*)?$/i);
  if (!m) return null;
  const webpUrl = m[1] + ".webp" + (m[3] || "");
  const diskPath = join("src/static", webpUrl.split("?")[0].replace(/^\//, ""));
  return existsSync(diskPath) ? webpUrl : null;
}

const baseTpl = readTpl("base.html");
const postTpl = readTpl("post.html");
const indexTpl = readTpl("blog-index.html");

function readTpl(name) {
  const p = join(TEMPLATES_DIR, name);
  if (!existsSync(p)) throw new Error(`Missing template: ${p}`);
  return readFileSync(p, "utf8");
}

function render(template, data) {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => {
    const v = k.split(".").reduce((o, kk) => (o == null ? "" : o[kk]), data);
    return v == null ? "" : String(v);
  });
}

function escapeHtml(s = "") {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function loadPosts() {
  if (!existsSync(POSTS_DIR)) return [];
  return readdirSync(POSTS_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = readFileSync(join(POSTS_DIR, f), "utf8");
      const { data, content } = matter(raw);
      const slug = data.slug || f.replace(/\.md$/, "");
      let comments = [];
      const cp = join(COMMENTS_DIR, `${slug}.json`);
      if (existsSync(cp)) {
        try { comments = JSON.parse(readFileSync(cp, "utf8")); } catch { /* ignore */ }
      }
      // Hero dedup: if the first <img> in the body matches ogImage, drop it
      // from the body so the hero (rendered separately) doesn't duplicate.
      // Reuse that image's alt text for the hero so we don't lose it.
      let bodyMd = content;
      let heroAlt = "";
      if (data.ogImage) {
        const firstImg = content.match(/!\[([^\]]*)\]\(([^)]+)\)/);
        if (firstImg && firstImg[2] === data.ogImage) {
          heroAlt = firstImg[1] || "";
          bodyMd = content.replace(firstImg[0], "").trimStart();
        }
      }
      return {
        ...data,
        slug,
        heroAlt: heroAlt || data.ogTitle || data.title || "",
        bodyHtml: marked.parse(bodyMd),
        comments,
        categoriesSlugged: (data.categories || []).map((c) => ({ name: c, slug: slugify(c) })),
      };
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function renderCategoryBadges(categories) {
  if (!categories?.length) return "";
  return categories
    .map((c) => `<a class="cat-badge" href="/blog/category/${c.slug}/">${escapeHtml(c.name)}</a>`)
    .join(" ");
}

function renderComments(comments) {
  if (!comments?.length) return "";
  const items = comments
    .map(
      (c) => `  <li class="comment">
    <header><strong>${escapeHtml(c.author || "Anonymous")}</strong> <span class="meta">· ${escapeHtml((c.date || "").slice(0, 10))}</span></header>
    <div class="comment-body">${marked.parseInline(c.content || "")}</div>
  </li>`,
    )
    .join("\n");
  return `<section class="comments">
  <h2>Comments (${comments.length})</h2>
  <p class="meta">Comments migrated from the original site. New comments aren't accepted here — drop a note via the <a href="/contact-us/">contact page</a> instead.</p>
  <ul class="comment-list">
${items}
  </ul>
</section>`;
}

function relatedFor(post, all) {
  const sameCats = new Set(post.categoriesSlugged.map((c) => c.slug));
  return all
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({
      post: p,
      overlap: p.categoriesSlugged.filter((c) => sameCats.has(c.slug)).length,
    }))
    .filter((x) => x.overlap > 0)
    .sort((a, b) =>
      b.overlap - a.overlap || String(b.post.date).localeCompare(String(a.post.date)),
    )
    .slice(0, RELATED_COUNT)
    .map((x) => x.post);
}

function renderRelated(related) {
  if (!related.length) return "";
  const cards = related
    .map(
      (p) => `    <article class="post-card related">
      <h3><a href="/${p.slug}/">${escapeHtml(p.title || p.slug)}</a></h3>
      <p class="meta">${escapeHtml(p.date || "")}</p>
    </article>`,
    )
    .join("\n");
  return `<section class="related" style="max-width:760px;margin:48px auto 0;">
  <h2>Related reading</h2>
  <div class="post-list">
${cards}
  </div>
</section>`;
}

function absoluteUrl(maybeRelative) {
  if (!maybeRelative) return `${SITE}/images/opengraph.jpg`;
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  return SITE + (maybeRelative.startsWith("/") ? maybeRelative : `/${maybeRelative}`);
}

function articleMetaTags(post) {
  const tags = [];
  if (post.date) {
    tags.push(`<meta property="article:published_time" content="${escapeHtml(post.date)}">`);
    tags.push(`<meta property="article:modified_time" content="${escapeHtml(post.date)}">`);
  }
  tags.push(`<meta property="article:author" content="Peter Bui">`);
  for (const c of post.categoriesSlugged) {
    tags.push(`<meta property="article:section" content="${escapeHtml(c.name)}">`);
    tags.push(`<meta property="article:tag" content="${escapeHtml(c.name)}">`);
  }
  return tags.join("\n");
}

function articleJsonLd(post, canonical) {
  const data = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${canonical}#article`,
    headline: post.title || post.slug,
    description: post.metaDescription || post.excerpt || "",
    image: absoluteUrl(post.ogImage),
    datePublished: post.date || undefined,
    dateModified: post.date || undefined,
    inLanguage: "en-AU",
    mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
    author: {
      "@type": "Person",
      name: "Peter Bui",
      url: `${SITE}/#operator`,
      sameAs: [
        "https://x.com/astroboysoup",
        "https://www.linkedin.com/in/peterbui1/",
        "https://linktr.ee/peterbui",
      ],
    },
    publisher: {
      "@type": "Organization",
      name: "cardanode",
      url: SITE,
      logo: { "@type": "ImageObject", url: `${SITE}/images/opengraph.jpg` },
    },
    articleSection: post.categoriesSlugged.map((c) => c.name),
    keywords: post.categoriesSlugged.map((c) => c.name).join(", "),
  };
  // Strip undefined keys
  const clean = JSON.parse(JSON.stringify(data));

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blog/` },
      ...(post.categoriesSlugged[0]
        ? [{
            "@type": "ListItem",
            position: 3,
            name: post.categoriesSlugged[0].name,
            item: `${SITE}/blog/category/${post.categoriesSlugged[0].slug}/`,
          }]
        : []),
      {
        "@type": "ListItem",
        position: post.categoriesSlugged[0] ? 4 : 3,
        name: post.title || post.slug,
        item: canonical,
      },
    ],
  };

  return `<script type="application/ld+json">${JSON.stringify(clean)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>`;
}

function indexJsonLd(canonical, headingText) {
  const data = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${canonical}#collection`,
    name: headingText,
    url: canonical,
    inLanguage: "en-AU",
    isPartOf: { "@type": "WebSite", "@id": `${SITE}/#website` },
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function renderPost(post, all) {
  const dir = join(OUT, post.slug);
  mkdirSync(dir, { recursive: true });

  const categoriesLine = post.categoriesSlugged.length
    ? " · " + renderCategoryBadges(post.categoriesSlugged)
    : "";
  const heroImage = post.ogImage
    ? renderPicture(post.ogImage, post.heroAlt || post.title || "", "hero")
    : "";
  const content =
    render(postTpl, {
      title: escapeHtml(post.title || post.slug),
      date: escapeHtml(post.date || ""),
      categoriesLine,
      heroImage,
      body: post.bodyHtml,
      commentsBlock: renderComments(post.comments),
    }) + renderRelated(relatedFor(post, all));

  const canonical = `${SITE}/${post.slug}/`;
  const html = render(baseTpl, {
    title: `${post.title || post.slug} · ADAOZ Cardano Stake Pool Australia`,
    description: post.metaDescription || post.excerpt || post.title || "",
    ogTitle: post.ogTitle || post.title || "",
    ogImageAbs: absoluteUrl(post.ogImage),
    canonical,
    articleMeta: articleMetaTags(post),
    jsonLd: articleJsonLd(post, canonical),
    content,
  });

  writeFileSync(join(dir, "index.html"), html);
}

function renderIndexPage(posts, pageNum, totalPages, opts = {}) {
  const { categoryName, categorySlug, totalAll } = opts;
  const _canonical_ = categorySlug
    ? (pageNum === 1 ? `${SITE}/blog/category/${categorySlug}/` : `${SITE}/blog/category/${categorySlug}/page/${pageNum}/`)
    : (pageNum === 1 ? `${SITE}/blog/` : `${SITE}/blog/page/${pageNum}/`);
  const cards = posts
    .map(
      (p) => `    <article class="post-card">
      <h2><a href="/${p.slug}/">${escapeHtml(p.title || p.slug)}</a></h2>
      <p class="meta">${escapeHtml(p.date || "")}${p.categoriesSlugged.length ? " · " + renderCategoryBadges(p.categoriesSlugged) : ""}${p.comments?.length ? ` · ${p.comments.length} comment${p.comments.length === 1 ? "" : "s"}` : ""}</p>
      ${p.excerpt ? `<p>${escapeHtml(p.excerpt)}</p>` : ""}
    </article>`,
    )
    .join("\n");

  const basePath = categorySlug ? `/blog/category/${categorySlug}` : "/blog";
  const pagination = totalPages > 1 ? renderPagination(pageNum, totalPages, basePath) : "";

  const heading = categoryName
    ? `Blog · ${escapeHtml(categoryName)}`
    : "Blog";
  const intro = categoryName
    ? `${posts.length} of ${totalAll} articles in <strong>${escapeHtml(categoryName)}</strong>. <a href="/blog/">← All articles</a>`
    : `${totalAll} articles on Cardano staking, DeFi, NFTs, stake pool operations, and Learn Cardano podcast episodes.`;

  const content = render(indexTpl, {
    heading,
    intro,
    cards,
    categoryStrip,
    pagination,
  });

  const html = render(baseTpl, {
    title:
      pageNum === 1
        ? `${heading} · ADAOZ Cardano Stake Pool Australia`
        : `${heading} · page ${pageNum} · ADAOZ Cardano Stake Pool Australia`,
    description: categoryName
      ? `${categoryName} articles from ADAOZ, the Australian Cardano stake pool. How to stake ADA, delegate to a Cardano stake pool, and more.`
      : "Stake ADA guides, how to delegate to a Cardano stake pool, Cardano DeFi, NFTs, stake pool operations, and Learn Cardano episodes from ADAOZ — Cardano Stake Pool Australia.",
    ogTitle: `${heading} · ADAOZ Cardano Stake Pool Australia`,
    ogImageAbs: `${SITE}/images/opengraph.jpg`,
    canonical: _canonical_,
    articleMeta: "",
    jsonLd: indexJsonLd(_canonical_, heading),
    content,
  });

  const outDir =
    pageNum === 1
      ? join(OUT, ...(categorySlug ? ["blog", "category", categorySlug] : ["blog"]))
      : join(OUT, ...(categorySlug ? ["blog", "category", categorySlug, "page", String(pageNum)] : ["blog", "page", String(pageNum)]));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "index.html"), html);
}

function renderPagination(current, total, basePath) {
  const pageHref = (n) => (n === 1 ? `${basePath}/` : `${basePath}/page/${n}/`);
  const link = (n, label) =>
    n === current
      ? `<span class="page current">${label}</span>`
      : `<a class="page" href="${pageHref(n)}">${label}</a>`;
  const parts = [];
  if (current > 1) parts.push(link(current - 1, "← Newer"));
  for (let n = 1; n <= total; n++) parts.push(link(n, String(n)));
  if (current < total) parts.push(link(current + 1, "Older →"));
  return `<nav class="pagination" aria-label="Pagination">${parts.join(" ")}</nav>`;
}

/* ---------------- run ---------------- */

const posts = loadPosts();

// Build category index
const categoryMap = new Map();
for (const p of posts) {
  for (const c of p.categoriesSlugged) {
    if (!categoryMap.has(c.slug)) categoryMap.set(c.slug, { name: c.name, slug: c.slug, posts: [] });
    categoryMap.get(c.slug).posts.push(p);
  }
}
const categories = [...categoryMap.values()].sort((a, b) => b.posts.length - a.posts.length);

// Category strip rendered above blog cards
const categoryStrip = `<nav class="cat-strip" aria-label="Categories">
  <a class="cat-pill" href="/blog/">All <span class="n">${posts.length}</span></a>
${categories
  .map(
    (c) => `  <a class="cat-pill" href="/blog/category/${c.slug}/">${escapeHtml(c.name)} <span class="n">${c.posts.length}</span></a>`,
  )
  .join("\n")}
</nav>`;

// Per-post pages
posts.forEach((p) => renderPost(p, posts));

// Main blog index (paginated)
const totalPages = Math.max(1, Math.ceil(posts.length / PAGE_SIZE));
for (let p = 1; p <= totalPages; p++) {
  const slice = posts.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  renderIndexPage(slice, p, totalPages, { totalAll: posts.length });
}

// Per-category index pages (paginated)
for (const cat of categories) {
  const catTotal = Math.max(1, Math.ceil(cat.posts.length / PAGE_SIZE));
  for (let p = 1; p <= catTotal; p++) {
    const slice = cat.posts.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    renderIndexPage(slice, p, catTotal, {
      categoryName: cat.name,
      categorySlug: cat.slug,
      totalAll: posts.length,
    });
  }
}

console.log(
  `✓ Generated ${posts.length} post pages + ${totalPages} blog index pages + ${categories.length} category indexes.`,
);

/* ---------------- HTML sitemap at /sitemap/ ---------------- */

function renderHtmlSitemap() {
  const sectionLinks = [
    { href: "/", label: "Home" },
    { href: "/#operator", label: "About — the operator (Peter Bui)" },
    { href: "/#delegate", label: "Delegate ADA to ADAOZ" },
    { href: "/#faq", label: "FAQ — Cardano staking questions" },
    { href: "/#podcast", label: "Learn Cardano Podcast" },
    { href: "/#contact", label: "Contact" },
  ];

  const catLinks = categories.map((c) => ({
    href: `/blog/category/${c.slug}/`,
    label: c.name,
    count: c.posts.length,
  }));

  const postLinks = posts.map((p) => ({
    href: `/${p.slug}/`,
    label: p.title || p.slug,
    date: p.date || "",
  }));

  const content = `<section class="container section">
  <div class="section-head">
    <div class="eyebrow">Sitemap</div>
    <h1>Every page on cardanode.com.au</h1>
    <p class="lede">A complete index of the site. Looking for the machine-readable version? <a href="/sitemap.xml">/sitemap.xml</a> is here too.</p>
  </div>

  <div class="sitemap-block">
    <h2>Main sections</h2>
    <ul class="sitemap-list">
      ${sectionLinks.map((l) => `<li><a href="${l.href}">${escapeHtml(l.label)}</a></li>`).join("\n      ")}
    </ul>
  </div>

  <div class="sitemap-block">
    <h2>Blog</h2>
    <ul class="sitemap-list">
      <li><a href="/blog/"><strong>All articles</strong> (${posts.length} posts)</a></li>
    </ul>
    <h3 style="margin-top:24px;">Categories</h3>
    <ul class="sitemap-list sitemap-cats">
      ${catLinks
        .map((c) => `<li><a href="${c.href}">${escapeHtml(c.label)}</a> <span class="sm-count">${c.count}</span></li>`)
        .join("\n      ")}
    </ul>
    <h3 style="margin-top:24px;">All ${posts.length} posts</h3>
    <ul class="sitemap-list sitemap-posts">
      ${postLinks
        .map((p) => `<li><a href="${p.href}">${escapeHtml(p.label)}</a>${p.date ? ` <span class="sm-date">${escapeHtml(p.date)}</span>` : ""}</li>`)
        .join("\n      ")}
    </ul>
  </div>

  <div class="sitemap-block">
    <h2>Site & tooling</h2>
    <ul class="sitemap-list">
      <li><a href="/sitemap.xml">XML sitemap (/sitemap.xml)</a></li>
      <li><a href="/privacy/">Privacy</a></li>
      <li><a href="/robots.txt">robots.txt</a></li>
      <li><a href="/llms.txt">llms.txt</a> — AI / LLM crawler summary</li>
    </ul>
  </div>
</section>`;

  const canonical = `${SITE}/sitemap/`;
  const html = render(baseTpl, {
    title: "Sitemap · ADAOZ Cardano Stake Pool Australia",
    description: "Complete index of every page on cardanode.com.au — sections, blog categories, and all 82 articles. Also linked at /sitemap.xml for crawlers.",
    ogTitle: "Sitemap · cardanode",
    ogImageAbs: `${SITE}/images/opengraph.png`,
    canonical,
    articleMeta: "",
    jsonLd: `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      "@id": `${canonical}#sitemap`,
      name: "Sitemap",
      url: canonical,
      inLanguage: "en-AU",
      isPartOf: { "@type": "WebSite", "@id": `${SITE}/#website` },
    })}</script>`,
    content,
  });

  mkdirSync(join(OUT, "sitemap"), { recursive: true });
  writeFileSync(join(OUT, "sitemap/index.html"), html);
  console.log(`✓ HTML sitemap at /sitemap/ (${sectionLinks.length} sections + ${categories.length} cats + ${posts.length} posts).`);
}

renderHtmlSitemap();

/* ---------------- sitemap.xml ---------------- */

const sitemapUrls = [];
const today = new Date().toISOString().slice(0, 10);

sitemapUrls.push({ loc: `${SITE}/`, lastmod: today, priority: "1.0", changefreq: "weekly" });
sitemapUrls.push({ loc: `${SITE}/blog/`, lastmod: today, priority: "0.9", changefreq: "weekly" });
sitemapUrls.push({ loc: `${SITE}/sitemap/`, lastmod: today, priority: "0.3", changefreq: "weekly" });
sitemapUrls.push({ loc: `${SITE}/privacy/`, lastmod: today, priority: "0.3", changefreq: "yearly" });

for (let p = 2; p <= totalPages; p++) {
  sitemapUrls.push({ loc: `${SITE}/blog/page/${p}/`, lastmod: today, priority: "0.6", changefreq: "weekly" });
}

for (const cat of categories) {
  sitemapUrls.push({ loc: `${SITE}/blog/category/${cat.slug}/`, lastmod: today, priority: "0.6", changefreq: "weekly" });
  const catTotal = Math.max(1, Math.ceil(cat.posts.length / PAGE_SIZE));
  for (let p = 2; p <= catTotal; p++) {
    sitemapUrls.push({ loc: `${SITE}/blog/category/${cat.slug}/page/${p}/`, lastmod: today, priority: "0.4", changefreq: "weekly" });
  }
}

for (const post of posts) {
  sitemapUrls.push({
    loc: `${SITE}/${post.slug}/`,
    lastmod: post.date || today,
    priority: "0.7",
    changefreq: "monthly",
  });
}

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`,
  )
  .join("\n")}
</urlset>
`;

writeFileSync(join(OUT, "sitemap.xml"), sitemapXml);
console.log(`✓ sitemap.xml with ${sitemapUrls.length} URLs.`);
