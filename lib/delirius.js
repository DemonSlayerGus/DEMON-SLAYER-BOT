import axios from 'axios'
import yts from 'yt-search'

export const DELIRIUS_BASE = 'https://api.delirius.online'

const http = axios.create({
  timeout: 25_000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
    Accept: 'application/json',
  },
})

function extractUrl(obj) {
  if (!obj) return null
  if (typeof obj === 'string' && /^https?:\/\//i.test(obj)) return obj
  if (typeof obj !== 'object') return null
  const candidates = [
    obj.download?.url,
    obj.download?.link,
    typeof obj.download === 'string' ? obj.download : null,
    obj.dl_url,
    obj.dl,
    obj.link,
    obj.url,
    obj.audio,
    obj.video,
    obj.hd,
    obj.org,
    obj.wm,
    obj.data?.download?.url,
    typeof obj.data?.download === 'string' ? obj.data.download : null,
    obj.data?.url,
    obj.data?.dl,
    obj.result?.download,
    obj.result?.url,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//i.test(c)) return c
  }
  return null
}

/**
 * Busca un video en YouTube usando Delirius ytsearch (con fallback a yt-search local).
 */
export async function searchYouTube(query) {
  const ytMatch = query.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/)
  const searchTerm = ytMatch ? `https://youtu.be/${ytMatch[1]}` : query

  // 1. Delirius ytsearch
  try {
    const { data } = await http.get(`${DELIRIUS_BASE}/search/ytsearch`, {
      params: { q: searchTerm },
      timeout: 15_000,
    })
    const list = Array.isArray(data?.data) ? data.data : []
    const item = ytMatch
      ? list.find(v => v.videoId === ytMatch[1] || v.url?.includes(ytMatch[1])) || list[0]
      : list.find(v => v.type === 'video') || list[0]

    if (item?.url) {
      return {
        url: item.url,
        title: item.title || 'Sin título',
        author: typeof item.author === 'string' ? item.author : (item.author?.name || 'Desconocido'),
        duration: item.duration || item.timestamp || 'Desconocida',
        views: item.views || 0,
        image: item.image || item.thumbnail || null,
        published: item.publishedAt || item.ago || '',
      }
    }
  } catch {}

  // 2. Fallback local con yt-search
  const res = await yts(searchTerm)
  const v = ytMatch
    ? res.videos.find(x => x.videoId === ytMatch[1]) || res.all[0]
    : res.videos[0] || res.all[0]

  if (!v) return null

  return {
    url: v.url,
    title: v.title || 'Sin título',
    author: v.author?.name || 'Desconocido',
    duration: v.timestamp || v.duration?.timestamp || 'Desconocida',
    views: v.views || 0,
    image: v.image || v.thumbnail || null,
    published: v.ago || '',
  }
}

/**
 * Descarga audio MP3 de YouTube usando la API de Delirius (ytmp3 -> ytmp3v2 -> spotify fallback).
 */
export async function downloadYouTubeAudio(ytUrl, fallbackQuery = '') {
  const endpoints = [
    `${DELIRIUS_BASE}/download/ytmp3?url=${encodeURIComponent(ytUrl)}`,
    `${DELIRIUS_BASE}/download/ytmp3v2?url=${encodeURIComponent(ytUrl)}`,
  ]

  let lastErr = 'La API de Delirius no devolvió un enlace de audio.'

  for (const ep of endpoints) {
    try {
      const { data } = await http.get(ep)
      if (!data || typeof data !== 'object') continue
      if (data.status === false) {
        lastErr = data.msg || data.message || lastErr
        continue
      }
      const d = data.data || data
      const dlUrl = extractUrl(d)
      if (dlUrl) {
        return {
          download: dlUrl,
          title: d.title || null,
          author: typeof d.author === 'string' ? d.author : (d.author?.name || null),
          image: d.image || d.thumbnail || null,
          duration: d.duration || null,
          quality: d.download?.quality || d.quality || '128kbps',
        }
      }
    } catch (e) {
      lastErr = e.response?.data?.msg || e.message || lastErr
    }
  }

  // Fallback vía Delirius Spotify si se pasó una búsqueda de canción
  if (fallbackQuery) {
    try {
      const { data: spSearch } = await http.get(`${DELIRIUS_BASE}/search/spotify`, {
        params: { q: fallbackQuery, limit: 1 },
        timeout: 12_000,
      })
      const track = spSearch?.data?.[0]
      if (track?.url) {
        const { data: spDl } = await http.get(`${DELIRIUS_BASE}/download/spotifydl`, {
          params: { url: track.url },
          timeout: 20_000,
        })
        const dlUrl = extractUrl(spDl?.data || spDl)
        if (dlUrl) {
          return {
            download: dlUrl,
            title: track.title || null,
            author: track.artist || null,
            image: track.image || null,
            duration: track.duration || null,
            quality: 'Spotify Audio',
          }
        }
      }
    } catch {}
  }

  throw new Error(lastErr)
}

/**
 * Descarga video MP4 de YouTube usando la API de Delirius (ytmp4 -> ytmp4v2).
 */
export async function downloadYouTubeVideo(ytUrl, quality = '360p') {
  const numQuality = String(quality).replace(/p$/i, '')
  const endpoints = [
    `${DELIRIUS_BASE}/download/ytmp4?url=${encodeURIComponent(ytUrl)}&format=${encodeURIComponent(quality)}`,
    `${DELIRIUS_BASE}/download/ytmp4v2?url=${encodeURIComponent(ytUrl)}&format=${encodeURIComponent(numQuality)}`,
    `${DELIRIUS_BASE}/download/ytmp4?url=${encodeURIComponent(ytUrl)}`,
  ]

  let lastErr = 'La API de Delirius no devolvió un enlace de video.'

  for (const ep of endpoints) {
    try {
      const { data } = await http.get(ep)
      if (!data || typeof data !== 'object') continue
      if (data.status === false) {
        lastErr = data.msg || data.message || lastErr
        continue
      }
      const d = data.data || data
      const dlUrl = extractUrl(d)
      if (dlUrl) {
        return {
          download: dlUrl,
          title: d.title || null,
          author: typeof d.author === 'string' ? d.author : (d.author?.name || null),
          image: d.image || d.thumbnail || null,
          duration: d.duration || null,
          views: d.views || null,
          quality: d.format || d.download?.quality || quality,
        }
      }
    } catch (e) {
      lastErr = e.response?.data?.msg || e.message || lastErr
    }
  }

  throw new Error(lastErr)
}

/**
 * Descarga video / imágenes / audio de TikTok usando Delirius.
 */
export async function downloadTikTok(url) {
  const { data } = await http.get(`${DELIRIUS_BASE}/download/tiktok`, {
    params: { url },
  })
  if (!data?.status || !data?.data) {
    throw new Error(data?.msg || 'No se pudo obtener el contenido de TikTok.')
  }
  return data.data
}

/**
 * Busca videos en TikTok usando Delirius.
 */
export async function searchTikTok(query) {
  const { data } = await http.get(`${DELIRIUS_BASE}/search/tiktoksearch`, {
    params: { query },
  })
  if (!data?.status || !Array.isArray(data?.meta) && !Array.isArray(data?.data)) {
    throw new Error(data?.msg || 'No se encontraron resultados en TikTok.')
  }
  return data.meta || data.data || []
}
