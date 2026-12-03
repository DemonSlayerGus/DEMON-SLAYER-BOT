import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import {
  proto,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
} from '@whiskeysockets/baileys'

const execFileAsync = promisify(execFile)

// Usar referencias en global para que recargar módulos (.fix) nunca parche doble proto.Message.encode
global.__gojoSoundStickerMap = global.__gojoSoundStickerMap || new Map()

const MAX_STICKER_BYTES = 495 * 1024

function toBuffer(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value || [])
}

function varint(value) {
  let n = Number(value)
  const out = []
  while (n > 127) {
    out.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return Buffer.from(out)
}

function ldField(fieldNumber, payload) {
  const bytes = toBuffer(payload)
  return Buffer.concat([
    varint((fieldNumber << 3) | 2),
    varint(bytes.length),
    bytes,
  ])
}

function varintField(fieldNumber, value) {
  return Buffer.concat([
    varint(fieldNumber << 3),
    varint(value),
  ])
}

/**
 * Parchea proto.Message.encode una sola vez en memoria para envolver
 * únicamente los stickers registrados con audio en el formato nativo de
 * WhatsApp Sound Stickers:
 *   Message (field 134: audioStickerMessage)
 *     -> field 1 (wrapper)
 *       -> field 26 (StickerMessage + field 24 = 0 + field 26 = AudioMessage)
 */
export function installSoundStickerPatch() {
  if (global.__gojoSoundStickerPatched) return

  if (
    !proto?.Message?.encode ||
    !proto?.Message?.StickerMessage?.encode ||
    !proto?.Message?.AudioMessage?.encode
  ) {
    throw new Error('Esta versión de Baileys no expone los encoders protobuf necesarios.')
  }

  const originalEncode = proto.Message.encode
  const encodeSticker = proto.Message.StickerMessage.encode
  const encodeAudio = proto.Message.AudioMessage.encode

  proto.Message.encode = function patchedSoundStickerEncode(message, writer) {
    const sticker = message?.stickerMessage
    const rawHash = sticker?.fileSha256
    if (!sticker || !rawHash) {
      return originalEncode.call(this, message, writer)
    }

    const hash = toBuffer(rawHash).toString('hex')
    const audioMessage = global.__gojoSoundStickerMap.get(hash)
    if (!audioMessage) {
      return originalEncode.call(this, message, writer)
    }

    const rest = { ...message }
    delete rest.stickerMessage

    const out = originalEncode.call(this, rest, writer)

    const stickerBytes = toBuffer(encodeSticker.call(proto.Message.StickerMessage, sticker).finish())
    const audioBytes = toBuffer(encodeAudio.call(proto.Message.AudioMessage, audioMessage).finish())

    const soundStickerBytes = Buffer.concat([
      stickerBytes,
      varintField(24, 0),
      ldField(26, audioBytes),
    ])

    const nested = ldField(26, soundStickerBytes)
    const wrapper = ldField(1, nested)

    out.uint32((134 << 3) | 2).bytes(wrapper)
    return out
  }

  global.__gojoSoundStickerPatched = true
}

export async function probeMediaInfo(inputPath, fallbackSeconds = 10) {
  let duration = fallbackSeconds > 0 ? fallbackSeconds : 10
  let hasAudio = true

  try {
    const { stdout: durOut } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      inputPath,
    ], { timeout: 20_000 })
    const parsed = Number.parseFloat(String(durOut || '').trim())
    if (Number.isFinite(parsed) && parsed > 0) duration = parsed
  } catch {}

  try {
    const { stdout: audOut } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0',
      inputPath,
    ], { timeout: 20_000 })
    hasAudio = Boolean(String(audOut || '').trim())
  } catch {
    hasAudio = true
  }

  return { duration, hasAudio }
}

/**
 * Convierte un video a WebP animado 512x512 <= 495 KB ajustando fps/calidad automáticamente.
 */
export async function encodeAnimatedStickerWebp(inputPath, outputPath, durationSec) {
  const presets = [
    { fps: 12, quality: 55 },
    { fps: 10, quality: 45 },
    { fps: 8, quality: 35 },
    { fps: 6, quality: 28 },
    { fps: 5, quality: 20 },
  ]

  let size = 0
  for (const preset of presets) {
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', inputPath,
      '-t', durationSec.toFixed(3),
      '-an',
      '-vf', `fps=${preset.fps},scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1`,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', String(preset.quality),
      '-compression_level', '6',
      '-loop', '0',
      '-vsync', '0',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 120_000 })

    size = fs.statSync(outputPath).size
    if (size > 0 && size <= MAX_STICKER_BYTES) break
  }

  if (!size || size > 500 * 1024) {
    throw new Error('El video es demasiado pesado para un sticker animado de 500 KB. Intenta con un clip más corto.')
  }

  return fs.readFileSync(outputPath)
}

/**
 * Genera un sticker animado WebP de ondas neón estilo Gojo a partir de un audio.
 */
export async function encodeWaveformStickerWebp(inputPath, outputPath, durationSec) {
  const presets = [
    { fps: 12, quality: 50 },
    { fps: 8, quality: 35 },
    { fps: 6, quality: 25 },
  ]

  let size = 0
  for (const preset of presets) {
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', inputPath,
      '-t', durationSec.toFixed(3),
      '-filter_complex', `[0:a]showwaves=s=512x512:mode=cline:rate=${preset.fps}:colors=0x00D4FF|0x8B5CF6,format=rgba[v]`,
      '-map', '[v]',
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', String(preset.quality),
      '-compression_level', '6',
      '-loop', '0',
      '-an',
      '-vsync', '0',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 120_000 })

    size = fs.statSync(outputPath).size
    if (size > 0 && size <= MAX_STICKER_BYTES) break
  }

  if (!size) throw new Error('No se pudo generar el sticker de ondas.')
  return fs.readFileSync(outputPath)
}

/**
 * Convierte audio a Ogg/Opus mono 32 kbps (48 kHz) en dos pasadas para máxima
 * compatibilidad con WhatsApp móvil (evita "Couldn't play sticker sound").
 */
export async function encodeStickerOpusAudio(inputPath, outputPath, durationSec) {
  const pass1Path = `${outputPath}.pass1.ogg`
  const audioDur = Math.max(0.5, durationSec - 0.05)

  try {
    // Pasada 1: extraer audio a Opus estéreo 64k
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', inputPath,
      '-t', audioDur.toFixed(3),
      '-map', '0:a:0',
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '64k',
      '-ar', '48000',
      '-application', 'audio',
      '-f', 'ogg',
      pass1Path,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 90_000 })

    // Pasada 2: normalizar a Opus mono 32k (formato nativo de WhatsApp sound stickers)
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', pass1Path,
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-ac', '1',
      '-ar', '48000',
      '-application', 'audio',
      '-f', 'ogg',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 90_000 })
  } finally {
    try { if (fs.existsSync(pass1Path)) fs.unlinkSync(pass1Path) } catch {}
  }

  const audioBuffer = fs.readFileSync(outputPath)
  if (!audioBuffer.length) throw new Error('FFmpeg generó un audio vacío.')
  return audioBuffer
}

/**
 * Sube el sticker WebP + audio Ogg/Opus y envía UN SOLO Sound Sticker nativo de WhatsApp.
 */
export async function sendNativeSoundSticker(sock, jid, stickerBuffer, audioBuffer, options = {}) {
  installSoundStickerPatch()

  if (typeof sock.waUploadToServer !== 'function') {
    throw new Error('El socket no expone waUploadToServer en esta versión de Baileys.')
  }

  const uploadOptions = { upload: sock.waUploadToServer }
  const [stickerUpload, audioUpload] = await Promise.all([
    prepareWAMessageMedia({ sticker: stickerBuffer }, uploadOptions),
    prepareWAMessageMedia({
      audio: audioBuffer,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: false,
    }, uploadOptions),
  ])

  const stickerMessage = stickerUpload?.stickerMessage
  const audioMessage = audioUpload?.audioMessage

  if (!stickerMessage?.fileSha256 || !audioMessage?.url || !audioMessage?.mediaKey) {
    throw new Error('No se pudieron obtener los metadatos de subida del sticker o audio.')
  }

  if (options.isAnimated !== undefined) {
    stickerMessage.isAnimated = Boolean(options.isAnimated)
  } else {
    stickerMessage.isAnimated = true
  }

  if (options.seconds && !audioMessage.seconds) {
    audioMessage.seconds = Math.max(1, Math.round(options.seconds))
  }

  const hash = toBuffer(stickerMessage.fileSha256).toString('hex')
  global.__gojoSoundStickerMap.set(hash, audioMessage)

  try {
    const generated = generateWAMessageFromContent(
      jid,
      { stickerMessage },
      {
        userJid: sock.user?.id,
        ...(options.quoted ? { quoted: options.quoted } : {}),
      }
    )

    await sock.relayMessage(jid, generated.message, {
      messageId: generated.key.id,
    })

    return generated.key.id
  } finally {
    global.__gojoSoundStickerMap.delete(hash)
  }
}
