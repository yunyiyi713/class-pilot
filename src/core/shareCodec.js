/**
 * 零后端分享协议编解码模块（原生 CompressionStream deflate-raw + Base64URL）
 * 若当前环境不支持 CompressionStream，则自动回退至 UTF-8 Base64URL（v0.）
 */

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64Url) {
  const padded = String(base64Url || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(String(base64Url || '').length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function readAllStreamChunks(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let totalLength = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.length;
  }

  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * 将课表/DDL 分享载荷编码为可放进 URL hash 的短 token
 */
export async function encodeSharePayload(payload) {
  if (!payload || !Array.isArray(payload.courses)) {
    throw new Error('分享载荷无效：缺少 courses 数组');
  }
  const jsonBytes = TEXT_ENCODER.encode(JSON.stringify(payload));

  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(jsonBytes);
    await writer.close();
    const compressed = await readAllStreamChunks(cs.readable);
    return {
      token: `v1.${bytesToBase64Url(compressed)}`,
      rawBytes: jsonBytes.length,
      compressedBytes: compressed.length
    };
  }

  const fallbackToken = `v0.${bytesToBase64Url(jsonBytes)}`;
  return {
    token: fallbackToken,
    rawBytes: jsonBytes.length,
    compressedBytes: jsonBytes.length
  };
}

/**
 * 解析并校验分享 token，还原课程与可选 DDL 数据
 */
export async function decodeSharePayload(token) {
  const cleaned = String(token || '').trim();
  if (!cleaned || (!cleaned.startsWith('v1.') && !cleaned.startsWith('v0.'))) {
    throw new Error('分享链接格式无法识别，请确认链接完整');
  }

  const version = cleaned.slice(0, 2);
  const body = cleaned.slice(3);
  if (!body) {
    throw new Error('分享链接内容为空');
  }

  let jsonBytes;
  try {
    const encodedBytes = base64UrlToBytes(body);
    if (version === 'v1') {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('当前浏览器不支持解压该分享链接');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(encodedBytes);
      await writer.close();
      jsonBytes = await readAllStreamChunks(ds.readable);
    } else {
      jsonBytes = encodedBytes;
    }
  } catch (err) {
    if (err.message.includes('不支持解压')) throw err;
    throw new Error('分享链接已损坏或被截断');
  }

  let payload;
  try {
    payload = JSON.parse(TEXT_DECODER.decode(jsonBytes));
  } catch {
    throw new Error('分享链接解析失败：数据不是有效 JSON');
  }

  if (!payload || !Array.isArray(payload.courses)) {
    throw new Error('分享数据缺少课表列表');
  }

  return payload;
}
