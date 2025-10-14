"""Utilities for fetching and summarising video metadata for prompting."""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlparse

import httpx

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/126.0.0.0 Safari/537.36"
)


@dataclass
class VideoMetadata:
    """Describes lightweight metadata extracted from a video page."""

    url: str
    platform: str | None = None
    title: str | None = None
    author: str | None = None
    description: str | None = None
    keywords: list[str] = field(default_factory=list)
    duration: str | None = None
    extras: dict[str, Any] = field(default_factory=dict)

    def to_prompt_fragment(self, *, max_description_chars: int = 600) -> str:
        """Render the metadata as a structured paragraph for prompting AI models."""

        lines: list[str] = []
        if self.title:
            lines.append(f"Title: {self.title.strip()}")
        if self.author:
            lines.append(f"Creator: {self.author.strip()}")
        if self.duration:
            lines.append(f"Approximate duration: {self.duration.strip()}")
        if self.keywords:
            joined = ", ".join(keyword for keyword in self.keywords[:12] if keyword)
            if joined:
                lines.append(f"Key topics: {joined}")
        if self.description:
            snippet = _truncate(self.description.strip(), max_description_chars)
            if snippet:
                lines.append(f"Summary: {snippet}")
        if not lines:
            return ""
        return "\n".join(lines)

    def to_payload(self) -> dict[str, Any]:
        """Return a JSON-safe payload of the metadata for front-end consumers."""

        return {
            "url": self.url,
            "platform": self.platform,
            "title": self.title,
            "author": self.author,
            "description": self.description,
            "keywords": self.keywords,
            "duration": self.duration,
            "extras": self.extras,
        }


META_TAG_RE = re.compile(
    r"<meta[^>]+(?:name|property)=(?:\"([^\"]+)\"|'([^']+)')[^>]*content=(?:\"([^\"]*)\"|'([^']*)')[^>]*>",
    re.IGNORECASE,
)
TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)


async def fetch_video_metadata(url: str) -> VideoMetadata:
    """Fetch best-effort metadata for a video URL without requiring provider APIs."""

    metadata = VideoMetadata(url=url)
    parsed = urlparse(url)
    host = (parsed.netloc or "").lower()
    platform = _infer_platform(host)
    metadata.platform = platform

    async with httpx.AsyncClient(timeout=10, headers={"User-Agent": USER_AGENT}) as client:
        if platform == "youtube":
            await _hydrate_youtube_metadata(client, url, metadata)
        elif platform == "tiktok":
            await _hydrate_oembed_metadata(
                client,
                url,
                metadata,
                "https://www.tiktok.com/oembed",
            )
        elif platform == "instagram":
            await _hydrate_instagram_metadata(client, url, metadata)
        else:
            await _hydrate_generic_metadata(client, url, metadata)

    if not metadata.title or not metadata.description:
        # Attempt a lightweight HTML scrape as a fallback.
        try:
            html_text = await _fetch_html(url)
        except Exception:  # noqa: BLE001 - errors result in partial metadata
            html_text = ""
        if html_text:
            _parse_html_metadata(html_text, metadata)

    metadata.keywords = sorted(set(keyword.strip() for keyword in metadata.keywords if keyword))
    return metadata


def _infer_platform(host: str) -> str | None:
    if "youtube" in host or "youtu.be" in host:
        return "youtube"
    if "tiktok" in host:
        return "tiktok"
    if "instagram" in host:
        return "instagram"
    return None


async def _hydrate_youtube_metadata(
    client: httpx.AsyncClient, url: str, metadata: VideoMetadata
) -> None:
    await _hydrate_oembed_metadata(
        client,
        url,
        metadata,
        "https://www.youtube.com/oembed",
        additional_fields={"thumbnail_url", "author_url"},
    )

    try:
        response = await client.get(url, follow_redirects=True)
        response.raise_for_status()
    except httpx.HTTPError:
        return
    _parse_html_metadata(response.text, metadata)


async def _hydrate_instagram_metadata(
    client: httpx.AsyncClient, url: str, metadata: VideoMetadata
) -> None:
    try:
        response = await client.get(url, follow_redirects=True)
        response.raise_for_status()
    except httpx.HTTPError:
        return
    _parse_html_metadata(response.text, metadata)


async def _hydrate_generic_metadata(
    client: httpx.AsyncClient, url: str, metadata: VideoMetadata
) -> None:
    try:
        response = await client.get(url, follow_redirects=True)
        response.raise_for_status()
    except httpx.HTTPError:
        return
    _parse_html_metadata(response.text, metadata)


async def _hydrate_oembed_metadata(
    client: httpx.AsyncClient,
    url: str,
    metadata: VideoMetadata,
    endpoint: str,
    additional_fields: set[str] | None = None,
) -> None:
    params = {"url": url, "format": "json"}
    try:
        response = await client.get(endpoint, params=params, follow_redirects=True)
        response.raise_for_status()
    except httpx.HTTPError:
        return
    try:
        payload = response.json()
    except ValueError:
        return

    metadata.title = metadata.title or payload.get("title")
    metadata.author = metadata.author or payload.get("author_name")
    metadata.description = metadata.description or payload.get("description")
    if additional_fields:
        for field in additional_fields:
            value = payload.get(field)
            if value is not None:
                metadata.extras[field] = value


async def _fetch_html(url: str) -> str:
    async with httpx.AsyncClient(timeout=10, headers={"User-Agent": USER_AGENT}) as client:
        response = await client.get(url, follow_redirects=True)
        response.raise_for_status()
        return response.text


def _parse_html_metadata(html_text: str, metadata: VideoMetadata) -> None:
    if not html_text:
        return
    for match in META_TAG_RE.finditer(html_text):
        name = match.group(1) or match.group(2) or ""
        content = match.group(3) or match.group(4) or ""
        if not name:
            continue
        name_lower = name.lower()
        value = html.unescape(content).strip()
        if not value:
            continue
        if name_lower in {"description", "og:description", "twitter:description"} and not metadata.description:
            metadata.description = value
        elif name_lower in {"og:title", "twitter:title"} and not metadata.title:
            metadata.title = value
        elif name_lower in {"author", "og:author", "twitter:creator"} and not metadata.author:
            metadata.author = value.lstrip("@")
        elif name_lower in {"video:duration", "duration"} and not metadata.duration:
            metadata.duration = value
        elif name_lower in {"keywords", "og:video:tag", "video:tag"}:
            metadata.keywords.extend(_split_keywords(value))
        elif name_lower.startswith("og:video:tag") or name_lower.startswith("video:tag"):
            metadata.keywords.extend(_split_keywords(value))
    title_match = TITLE_RE.search(html_text)
    if title_match and not metadata.title:
        metadata.title = html.unescape(title_match.group(1).strip())


def _split_keywords(value: str) -> list[str]:
    if not value:
        return []
    if "," in value:
        return [item.strip() for item in value.split(",") if item.strip()]
    if "#" in value:
        return [item.strip("# ") for item in value.split("#") if item.strip("# ")]
    return [value.strip()]


def _truncate(value: str, max_chars: int) -> str:
    if len(value) <= max_chars:
        return value
    return value[: max_chars - 1].rstrip() + "…"
