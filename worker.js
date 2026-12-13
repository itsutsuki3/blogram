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

function normalizeArticlePath(value) {
  try {
    return new URL(value).pathname.replace(/\\/+$/, "");
  } catch {
    return "";
  }
}

async function loadThumbnailMap(env, requestUrl) {
  try {
    const response = await fetch("https://raw.githubusercontent.com/itsutsuki3/blogram/main/data/thumbnails.csv", {
      headers: { Accept: "text/csv" },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (!response.ok) return new Map();
    const lines = (await response.text()).split(/\\r?\\n/).slice(1);
    const map = new Map();
    for (const line of lines) {
      if (!line.trim()) continue;
      const [articleUrl, imageUrl] = line.split(",");
      if (articleUrl && imageUrl) map.set(normalizeArticlePath(articleUrl), imageUrl.trim());
    }
    return map;
  } catch (error) {
    return new Map();
  }
}

async function addArticleThumbnails(posts, env, requestUrl) {
  const thumbnails = await loadThumbnailMap(env, requestUrl);
  for (const post of posts) {
    const imageUrl = thumbnails.get(normalizeArticlePath(post.url));
    if (imageUrl) post.image = imageUrl;
  }
  const missing = posts.filter((post) => !post.image && post.url);
  if (!missing.length) return posts;

  try {
    const postsUrl = new URL("/wp-json/wp/v2/posts", FEED_URL);
    postsUrl.searchParams.set("per_page", "100");
    postsUrl.searchParams.set("_fields", "link,featured_media");
    const postsResponse = await fetch(postsUrl, {
      headers: { Accept: "application/json" },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (!postsResponse.ok) return posts;

    const wordpressPosts = await postsResponse.json();
    const postByPath = new Map(
      wordpressPosts.map((post) => [
        new URL(post.link).pathname.replace(/\/+$/, ""),
        post,
      ])
    );
    const mediaIds = [...new Set(missing
      .map((post) => postByPath.get(new URL(post.url).pathname.replace(/\/+$/, ""))?.featured_media)
      .filter((id) => id > 0))];
    if (!mediaIds.length) return posts;

    const mediaUrl = new URL("/wp-json/wp/v2/media", FEED_URL);
    mediaUrl.searchParams.set("include", mediaIds.join(","));
    mediaUrl.searchParams.set("_fields", "id,source_url");
    const mediaResponse = await fetch(mediaUrl, {
      headers: { Accept: "application/json" },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (!mediaResponse.ok) return posts;

    const mediaById = new Map(
      (await mediaResponse.json()).map((media) => [media.id, media.source_url])
    );
    for (const post of missing) {
      const wordpressPost = postByPath.get(new URL(post.url).pathname.replace(/\/+$/, ""));
      if (wordpressPost) post.image = mediaById.get(wordpressPost.featured_media) || "";
    }
  } catch (error) {
    // Keep the feed available even when WordPress image metadata is unavailable.
  }
  return posts;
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
        const posts = await addArticleThumbnails(parseFeed(await response.text()), env, request.url);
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
