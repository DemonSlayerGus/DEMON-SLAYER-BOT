export const DELIRIUS_BASE = 'https://api.delirius.online'
const ALYA_BASE = 'https://api.alyacore.xyz'
const ALYA_KEY = 'LUFFY-FIX67'
const IZUKA_BASE = 'https://my.izuka-api.xyz'
const NEXRAY_BASE = 'https://api.nexray.eu.cc'
const TIKWM_BASE = 'https://www.tikwm.com'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

// Caché RAM ligera (5 min) para búsquedas y enlaces recién resueltos
const cache = new Map()
const CACHE_TTL = 5 * 60 * 1000

// Caché RAM de Buffers precalentados (3 min, máx 6 audios para cuidar la RAM)
const audioBufCache = new Map()
const AUDIO_BUF_TTL = 3 * 60 * 1000
const MAX_AUDIO_BUFS = 6

function getCached(key) {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() > entry.exp) {
    cache.delete(key)
    return null
  }
  return entry.val
}

function setCached(key, val) {
  if (cache.size > 80) cache.delete(cache.keys().next().value)
  cache.set(key, { val, exp: Date.now() + CACHE_TTL })
}

function pruneAudioBufCache() {
  const now = Date.now()
  for (const [k, v] of audioBufCache) {
    if (now > v.exp) audioBufCache.delete(k)
  }
  while (audioBufCache.size > MAX_AUDIO_BUFS) {
    audioBufCache.delete(audioBufCache.keys().next().value)
  }
}

/**
 * Obtiene el audio MP3 de YouTube reutilizando la descarga precalentada si ya existe.
 * Intenta bajar el Buffer en RAM (rápido, ~1.5s); si el espejo está lento (>12s),
 * devuelve `{ url }` directo para que Baileys lo envíe en streaming sin demoras ni fallos.
 */
export function getYouTubeAudioBuffer(ytUrl) {
  pruneAudioBufCache()
  const hit = audioBufCache.get(ytUrl)
  if (hit && Date.now() <= hit.exp) return hit.promise

  const promise = (async () => {
    const dl = await downloadYouTubeAudio(ytUrl)
    try {
      const buffer = await fetchMediaBuffer(dl.download, { timeout: 12_000 })
      return { media: buffer, title: dl.title, duration: dl.duration, quality: dl.quality }
    } catch {
      return { media: { url: dl.download }, title: dl.title, duration: dl.duration, quality: dl.quality }
    }
  })().catch(err => {
    audioBufCache.delete(ytUrl)
    throw err
  })

  audioBufCache.set(ytUrl, { promise, exp: Date.now() + AUDIO_BUF_TTL })
  return promise
}

/**
 * Precalienta en segundo plano el MP3 (buffer listo en RAM) primero para no competir
 * por ancho de banda ni rate-limit, y al terminar deja listo el enlace MP4.
 */
export function prewarmYouTube(ytUrl) {
  if (!ytUrl) return
  getYouTubeAudioBuffer(ytUrl)
    .then(() => downloadYouTubeVideo(ytUrl, '360').catch(() => {}))
    .catch(() => {})
}

async function getJson(url, { timeout = 15_000, headers = {} } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        ...headers,
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function extractUrl(obj) {
  if (!obj) return null
  if (typeof obj === 'string' && /^https?:\/\//i.test(obj)) return obj
  if (typeof obj !== 'object') return null
  const candidates = [
    obj.dl,
    obj.download?.url,
    obj.download?.link,
    typeof obj.download === 'string' ? obj.download : null,
    obj.dl_url,
    obj.link,
    obj.url,
    obj.hdplay,
    obj.play,
    obj.audio,
    obj.video,
    obj.hd,
    obj.org,
    obj.wm,
    obj.data?.dl,
    obj.data?.download?.url,
    typeof obj.data?.download === 'string' ? obj.data.download : null,
    obj.data?.url,
    obj.result?.download,
    obj.result?.url,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//i.test(c)) return c
  }
  return null
}

/**
 * Descarga un archivo multimedia a Buffer verificando que sea real (no HTML/error).
 */
export async function fetchMediaBuffer(url, { timeout = 50_000, maxBytes = 65 * 1024 * 1024, referer } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const headers = { 'User-Agent': UA }
    if (referer) headers.Referer = referer
    const res = await fetch(url, { signal: ctrl.signal, headers, redirect: 'follow' })
    if (!res.ok) throw new Error(`HTTP ${res.status} al descargar archivo`)
    const cl = Number(res.headers.get('content-length') || 0)
    if (cl && cl > maxBytes) {
      throw new Error(`Archivo demasiado pesado (${(cl / 1024 / 1024).toFixed(1)} MB)`)
    }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length < 2048) throw new Error('Archivo vacío o demasiado pequeño.')
    if (buf.length > maxBytes) {
      throw new Error(`Archivo demasiado pesado (${(buf.length / 1024 / 1024).toFixed(1)} MB)`)
    }
    const ct = String(res.headers.get('content-type') || '').toLowerCase()
    if (ct.includes('text/html') || buf.subarray(0, 15).toString('utf8').trimStart().startsWith('<!DOCTYPE')) {
      throw new Error('El servidor devolvió HTML en lugar de multimedia.')
    }
    return buf
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Búsqueda ultra-rápida en YouTube: corre en paralelo Delirius, AlyaCore y yt-search.
 * Si es un enlace directo de YouTube, usa oEmbed (~100ms) sin esperar búsqueda.
 */
export async function searchYouTube(query) {
  const clean = String(query || '').trim()
  const cacheKey = `ytsearch:${clean.toLowerCase()}`
  const hit = getCached(cacheKey)
  if (hit) return hit

  const ytMatch = clean.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/)
  if (ytMatch) {
    const id = ytMatch[1]
    const url = `https://youtu.be/${id}`
    try {
      const data = await getJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { timeout: 4_000 })
      const info = {
        url,
        videoId: id,
        title: data?.title || 'Video de YouTube',
        author: data?.author_name || 'YouTube',
        duration: '',
        views: 0,
        image: data?.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      }
      setCached(cacheKey, info)
      return info
    } catch {
      return {
        url,
        videoId: id,
        title: 'Video de YouTube',
        author: 'YouTube',
        duration: '',
        views: 0,
        image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      }
    }
  }

  // Correr búsquedas en paralelo: el primero que responda gana (< 1s)
  const racers = [
    // 1. Delirius ytsearch
    getJson(`${DELIRIUS_BASE}/search/ytsearch?q=${encodeURIComponent(clean)}`, { timeout: 6_000 }).then(data => {
      const list = Array.isArray(data?.data) ? data.data : []
      const item = list.find(v => v.type === 'video' && v.url) || list.find(v => v.url)
      if (!item?.url) throw new Error('empty')
      return {
        url: item.url,
        videoId: item.videoId || null,
        title: item.title || 'Sin título',
        author: typeof item.author === 'string' ? item.author : (item.author?.name || 'Desconocido'),
        duration: item.duration || item.timestamp || '',
        views: item.views || 0,
        image: item.image || item.thumbnail || null,
      }
    }),
    // 2. AlyaCore yt search
    getJson(`${ALYA_BASE}/search/yt?query=${encodeURIComponent(clean)}&key=${ALYA_KEY}`, { timeout: 6_000 }).then(data => {
      const list = data?.result || data?.data || []
      const item = Array.isArray(list) ? list.find(v => v.url) : null
      if (!item?.url) throw new Error('empty')
      return {
        url: item.url,
        videoId: null,
        title: item.title || 'Sin título',
        author: item.autor || item.author || 'Desconocido',
        duration: item.duration || '',
        views: Number(String(item.views || '0').replace(/\D/g, '')) || 0,
        image: item.banner || item.thumbnail || null,
      }
    }),
    // 3. yt-search local (importación dinámica segura)
    import('yt-search').then(mod => (mod.default || mod)(clean)).then(res => {
      const v = res?.videos?.[0] || res?.all?.[0]
      if (!v?.url) throw new Error('empty')
      return {
        url: v.url,
        videoId: v.videoId || null,
        title: v.title || 'Sin título',
        author: v.author?.name || 'Desconocido',
        duration: v.timestamp || v.duration?.timestamp || '',
        views: v.views || 0,
        image: v.image || v.thumbnail || null,
      }
    }),
  ]

  try {
    const info = await Promise.any(racers)
    setCached(cacheKey, info)
    return info
  } catch {
    return null
  }
}

/**
 * Descarga audio MP3 de YouTube ULTRA-RÁPIDO (carrera paralela: AlyaCore + Delirius).
 */
export async function downloadYouTubeAudio(ytUrl) {
  const cacheKey = `ytmp3:${ytUrl}`
  const hit = getCached(cacheKey)
  if (hit) return hit

  const racers = [
    // 1. AlyaCore ytmp3 (~1.8s, 320kbps MP3 verificado)
    getJson(`${ALYA_BASE}/dl/ytmp3?url=${encodeURIComponent(ytUrl)}&key=${ALYA_KEY}`, { timeout: 15_000 }).then(data => {
      const dl = data?.status && extractUrl(data.data || data)
      if (!dl) throw new Error(data?.message || 'AlyaCore sin enlace')
      return {
        download: dl,
        title: data.data?.title || null,
        duration: data.data?.duration || null,
        quality: data.data?.quality || '320kbps',
      }
    }),
    // 2. Delirius ytmp3 (en paralelo por si responde más rápido)
    getJson(`${DELIRIUS_BASE}/download/ytmp3?url=${encodeURIComponent(ytUrl)}`, { timeout: 10_000 }).then(data => {
      if (!data || typeof data !== 'object' || data.status === false) throw new Error('Delirius error')
      const d = data.data || data
      const dl = extractUrl(d)
      if (!dl) throw new Error('Delirius sin enlace')
      return {
        download: dl,
        title: d.title || null,
        duration: d.duration || null,
        quality: d.download?.quality || '128kbps',
      }
    }),
  ]

  try {
    const res = await Promise.any(racers)
    setCached(cacheKey, res)
    return res
  } catch {
    throw new Error('No se pudo obtener el audio MP3 en este momento. Intenta de nuevo.')
  }
}

/**
 * Descarga video MP4 de YouTube ULTRA-RÁPIDO (carrera paralela: AlyaCore ytmp4v2 + Delirius ytmp4).
 * Usa 360p por defecto para carga ultrarrápida en WhatsApp (o la calidad que se pida).
 */
export async function downloadYouTubeVideo(ytUrl, quality = '360') {
  const qNum = String(quality).replace(/p$/i, '') || '360'
  const cacheKey = `ytmp4:${ytUrl}:${qNum}`
  const hit = getCached(cacheKey)
  if (hit) return hit

  const racers = [
    // 1. AlyaCore ytmp4v2 (~2s, MP4 real con audio incluido)
    getJson(`${ALYA_BASE}/dl/ytmp4v2?url=${encodeURIComponent(ytUrl)}&quality=${encodeURIComponent(qNum)}&key=${ALYA_KEY}`, { timeout: 22_000 }).then(data => {
      const dl = data?.status && extractUrl(data.data || data)
      if (!dl) throw new Error(data?.message || 'AlyaCore sin enlace')
      return {
        download: dl,
        title: data.data?.title || null,
        duration: data.data?.duration || null,
        quality: data.data?.quality || `${qNum}p`,
      }
    }),
    // 2. Delirius ytmp4 (en paralelo)
    getJson(`${DELIRIUS_BASE}/download/ytmp4?url=${encodeURIComponent(ytUrl)}&format=${encodeURIComponent(qNum)}p`, { timeout: 10_000 }).then(data => {
      if (!data || typeof data !== 'object' || data.status === false) throw new Error('Delirius error')
      const d = data.data || data
      const dl = extractUrl(d)
      if (!dl) throw new Error('Delirius sin enlace')
      return {
        download: dl,
        title: d.title || null,
        duration: d.duration || null,
        quality: d.format || `${qNum}p`,
      }
    }),
  ]

  try {
    const res = await Promise.any(racers)
    setCached(cacheKey, res)
    return res
  } catch {
    // Último intento sin forzar calidad en AlyaCore ytmp4v2
    const data = await getJson(`${ALYA_BASE}/dl/ytmp4v2?url=${encodeURIComponent(ytUrl)}&key=${ALYA_KEY}`, { timeout: 25_000 })
    const dl = data?.status && extractUrl(data.data || data)
    if (!dl) throw new Error('No se pudo obtener el video MP4 en este momento.')
    const res = {
      download: dl,
      title: data.data?.title || null,
      duration: data.data?.duration || null,
      quality: data.data?.quality || '720p',
    }
    setCached(cacheKey, res)
    return res
  }
}

/**
 * Descarga TikTok por URL ULTRA-RÁPIDO (carrera paralela: AlyaCore + Izuka + TikWM).
 * Soporta videos HD sin marca de agua, carrusel de fotos y audio MP3.
 */
export async function downloadTikTok(url) {
  const cleanUrl = String(url || '').trim()
  const cacheKey = `tt:${cleanUrl}`
  const hit = getCached(cacheKey)
  if (hit) return hit

  const racers = [
    // 1. AlyaCore TikTok (~2s)
    getJson(`${ALYA_BASE}/dl/tiktok?url=${encodeURIComponent(cleanUrl)}&key=${ALYA_KEY}`, { timeout: 12_000 }).then(data => {
      const d = data?.data
      if (!data?.status || !d) throw new Error('AlyaCore sin datos')
      const images = Array.isArray(d.images) ? d.images.filter(Boolean) : []
      const videoUrl = d.dl || d.hdplay || d.play || null
      if (!videoUrl && !images.length) throw new Error('AlyaCore sin media')
      return {
        title: d.title || 'Video de TikTok',
        author: d.author?.nickname || d.author?.username || (typeof d.author === 'string' ? d.author : 'TikTok'),
        likes: d.likes || d.digg_count || 0,
        comments: d.comments || d.comment_count || 0,
        shares: d.shares || d.share_count || 0,
        views: d.views || d.play_count || 0,
        videoUrl,
        audioUrl: d.music || d.audio || null,
        images,
      }
    }),
    // 2. Izuka TikTok (~2.5s, devuelve play + music + images + stats completos)
    getJson(`${IZUKA_BASE}/api/downloader/tiktok?url=${encodeURIComponent(cleanUrl)}`, { timeout: 12_000 }).then(data => {
      const d = data?.result
      if (!data?.status || !d) throw new Error('Izuka sin datos')
      const images = Array.isArray(d.images) ? d.images.filter(Boolean) : []
      const videoUrl = d.hdplay || d.play || d.wmplay || null
      if (!videoUrl && !images.length) throw new Error('Izuka sin media')
      return {
        title: d.title || 'Video de TikTok',
        author: d.author?.nickname || d.author?.unique_id || 'TikTok',
        likes: d.digg_count || 0,
        comments: d.comment_count || 0,
        shares: d.share_count || 0,
        views: d.play_count || 0,
        videoUrl,
        audioUrl: d.music || d.music_info?.play || null,
        images,
      }
    }),
    // 3. TikWM (~2.8s, súper estable para videos + carruseles + audio)
    getJson(`${TIKWM_BASE}/api/?url=${encodeURIComponent(cleanUrl)}&hd=1`, {
      timeout: 12_000,
      headers: { Referer: 'https://www.tikwm.com/' },
    }).then(data => {
      const d = data?.data
      if (data?.code !== 0 || !d) throw new Error('TikWM sin datos')
      const images = Array.isArray(d.images) ? d.images.filter(Boolean) : []
      const videoUrl = d.hdplay || d.play || d.wmplay || null
      if (!videoUrl && !images.length) throw new Error('TikWM sin media')
      return {
        title: d.title || 'Video de TikTok',
        author: d.author?.nickname || d.author?.unique_id || 'TikTok',
        likes: d.digg_count || 0,
        comments: d.comment_count || 0,
        shares: d.share_count || 0,
        views: d.play_count || 0,
        videoUrl,
        audioUrl: d.music || d.music_info?.play || null,
        images,
      }
    }),
  ]

  try {
    const res = await Promise.any(racers)
    setCached(cacheKey, res)
    return res
  } catch {
    throw new Error('No se pudo descargar ese enlace de TikTok. Verifica que sea público.')
  }
}

/**
 * Busca videos en TikTok por texto (Nexray + Delirius en paralelo).
 */
export async function searchTikTok(query) {
  const clean = String(query || '').trim()
  const cacheKey = `ttsearch:${clean.toLowerCase()}`
  const hit = getCached(cacheKey)
  if (hit) return hit

  const racers = [
    // 1. Nexray TikTok Search (verificado 200 OK con MP4 directo)
    getJson(`${NEXRAY_BASE}/search/tiktok?q=${encodeURIComponent(clean)}`, { timeout: 12_000 }).then(data => {
      const list = Array.isArray(data?.result) ? data.result : []
      const item = list.find(x => typeof x?.data === 'string' && x.data.startsWith('http'))
      if (!item) throw new Error('Nexray sin resultados')
      return {
        title: item.title || clean,
        author: item.author?.nickname || item.author?.unique_id || 'TikTok',
        likes: item.stats?.likes || 0,
        comments: item.stats?.comments || 0,
        shares: item.stats?.shares || 0,
        views: item.stats?.views || 0,
        videoUrl: item.data,
        audioUrl: item.music_info?.play || null,
        images: [],
      }
    }),
    // 2. Delirius TikTok Search
    getJson(`${DELIRIUS_BASE}/search/tiktoksearch?query=${encodeURIComponent(clean)}`, { timeout: 8_000 }).then(data => {
      const list = data?.meta || data?.data || []
      const item = Array.isArray(list) ? list.find(x => x?.hd || x?.org || x?.play) : null
      if (!item) throw new Error('Delirius sin resultados')
      return {
        title: item.title || clean,
        author: item.author?.nickname || item.author?.username || 'TikTok',
        likes: item.like || item.digg_count || 0,
        comments: item.comment || 0,
        shares: item.share || 0,
        views: item.repro || item.play_count || 0,
        videoUrl: item.hd || item.org || item.play || item.wm,
        audioUrl: item.music?.play || null,
        images: [],
      }
    }),
  ]

  try {
    const res = await Promise.any(racers)
    setCached(cacheKey, res)
    return res
  } catch {
    throw new Error(`No encontré videos en TikTok para: "${clean}"`)
  }
}
