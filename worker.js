// Bloglam: 静的アセット配信 + /api/posts（ブログRSSをJSON化）
// 旧Cloudflare Pages Functions の /api/posts を置き換えるもの。

const FEED_URL = "https://itsuki-campuslife.com/feed/";

function decodeEntities(text) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}>([\s\\S]*?)</${name}>`));
  return match ? decodeEntities(match[1]) : "";
}

function firstImage(item, ...htmlFields) {
  const media = item.match(/<(?:media:thumbnail|media:content|enclosure)[^>]+(?:url|href)=["']([^"']+)["']/i);
  if (media) return decodeEntities(media[1]);

  for (const html of htmlFields) {
    const images = [...html.matchAll(/<img\b([^>]*)>/gi)];
    for (const image of images) {
      const attrs = image[1];
      const candidates = [
        attrs.match(/data-(?:src|original|lazy-src)=["']([^"']+)["']/i),
        attrs.match(/\bsrc=["']([^"']+)["']/i),
        attrs.match(/\bsrcset=["']([^"']+)["']/i),
      ];
      for (const candidate of candidates) {
        if (!candidate) continue;
        const value = decodeEntities(candidate[1].split(",")[0].trim().split(/\s+/)[0]);
        if (value && !/^data:image\//i.test(value) && !/transparent\.gif/i.test(value)) return value;
      }
    }
  }
  return "";
}

async function addArticleThumbnails(posts) {
  return Promise.all(posts.map(async (post) => {
    if (post.image || !post.url) return post;
    try {
      const response = await fetch(post.url, {
        headers: { Accept: "text/html" },
        cf: { cacheTtl: 3600, cacheEverything: true },
      });
      if (!response.ok) return post;
      const html = await response.text();
      const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
      for (const meta of metaTags) {
        const property = meta.match(/(?:property|name)=["'](og:image|twitter:image)["']/i);
        if (!property) continue;
        const content = meta.match(/\bcontent=["']([^"']+)["']/i);
        if (content) {
          post.image = decodeEntities(content[1]);
          break;
        }
      }
    } catch (error) {
      // Keep the post available even when its page image cannot be fetched.
    }
    return post;
  }));
}

function parseFeed(xml) {
  const posts = [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  items.forEach((item, index) => {
    const tags = [...item.matchAll(/<category>([\s\S]*?)<\/category>/g)].map((m) =>
      decodeEntities(m[1])
    );
    const content = tag(item, "content:encoded");
    const description = tag(item, "description");
    const excerpt = stripTags(description).slice(0, 140);
    posts.push({
      id: `rss-${index}`,
      title: tag(item, "title"),
      url: tag(item, "link"),
      date: tag(item, "pubDate"),
      excerpt,
      tags,
      image: firstImage(item, content, description),
    });
  });
  return posts;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/posts") {
      try {
        const response = await fetch(FEED_URL, {
          headers: { Accept: "application/rss+xml, application/xml, text/xml" },
          cf: { cacheTtl: 600, cacheEverything: true },
        });
        if (!response.ok) throw new Error(`feed HTTP ${response.status}`);
        const posts = await addArticleThumbnails(parseFeed(await response.text()));
        if (!posts.length) throw new Error("feed has no items");
        return Response.json(
          { posts, updatedAt: new Date().toISOString(), source: FEED_URL },
          { headers: { "Cache-Control": "public, max-age=600" } }
        );
      } catch (error) {
        return Response.json({ error: "feed unavailable" }, { status: 502 });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
