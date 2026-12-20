// api/mcp.js
// NutriSense Dynamic Model Context Protocol (MCP) Server — Stateless Streamable HTTP (JSON-RPC 2.0)
// Optimized for Vercel Hobby + Supabase Free Plan:
// • 1-Paste Auth via Personal MCP Token (Authorization: Bearer ns_mcp_... OR ?token=ns_mcp_... Magic URL) + Supabase JWT
// • 2-Tier Anti-Spam Shield (Warm-Memory IP Guard + Atomic Zero-Bloat Supabase Counter)
// • 15 Dynamic Tools across Nutrition, Period Analytics, Meal Planning, LLM Vision Plate Scanner, Recipes & FitJourney

import {
  authenticateMcpRequest,
  checkIpMemoryShield,
  redactMcpSecrets,
} from './_lib/mcpAuth.js';
import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  MCP_TOOLS,
  executeAuthenticatedMcpTool,
  getMcpPromptPayload,
  isWriteToolCall,
  readMcpResource,
} from './_lib/mcpTools.js';

const SERVER_INFO = {
  name: 'nutrisense-mcp-server',
  version: '2.0.0',
};

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB strict cap (prevents oversized payload spam)

function negotiateProtocolVersion(requested) {
  const reqVer = String(requested || '').trim();
  if (SUPPORTED_PROTOCOL_VERSIONS.includes(reqVer)) return reqVer;
  return '2024-11-05';
}

function makeRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function makeRpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code,
      message: redactMcpSecrets(message),
      ...(data ? { data } : {}),
    },
  };
}

async function handleSingleRpcMessage(req, rpc) {
  if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc)) {
    return { status: 400, payload: makeRpcError(null, -32600, 'Invalid JSON-RPC 2.0 request object.') };
  }

  const hasId = Object.prototype.hasOwnProperty.call(rpc, 'id') && rpc.id !== undefined;
  const id = hasId && (typeof rpc.id === 'string' || typeof rpc.id === 'number' || rpc.id === null) ? rpc.id : null;
  const method = typeof rpc.method === 'string' ? rpc.method : '';
  if (!method || method === '__proto__' || method === 'constructor' || method === 'prototype') {
    return { status: 400, payload: makeRpcError(id, -32600, 'Invalid JSON-RPC method.') };
  }
  const params = rpc.params && typeof rpc.params === 'object' && !Array.isArray(rpc.params) ? rpc.params : {};

  // Pure JSON-RPC notifications (e.g. notifications/initialized, notifications/cancelled) have no id
  if (!hasId || method.startsWith('notifications/')) {
    return { status: 202, payload: null };
  }

  if (method === 'ping') {
    return { status: 200, payload: makeRpcResult(id, {}) };
  }

  // Discovery methods protected by Tier-1 IP rate limit so MCP clients can handshake smoothly
  if (
    method === 'initialize' ||
    method === 'tools/list' ||
    method === 'resources/list' ||
    method === 'resources/read' ||
    method === 'prompts/list' ||
    method === 'prompts/get'
  ) {
    const shield = checkIpMemoryShield(req, { isDiscovery: true });
    if (!shield.allowed) {
      return {
        status: 429,
        retryAfterSec: shield.retryAfterSec,
        payload: makeRpcError(id, -32029, shield.message, { code: shield.code }),
      };
    }

    if (method === 'initialize') {
      return {
        status: 200,
        payload: makeRpcResult(id, {
          protocolVersion: negotiateProtocolVersion(params.protocolVersion),
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            'NutriSense Personal Nutrition & FitJourney MCP Server. Use get_user_nutrition_context first when personalizing advice. When the user shares a food photo, identify each dish and estimated weight in grams using your own multimodal vision, then call analyze_detected_food_plate for clinical portion sizing, allergy checks, healthy swaps, and Bangladeshi recipes.',
        }),
      };
    }

    if (method === 'tools/list') {
      return { status: 200, payload: makeRpcResult(id, { tools: MCP_TOOLS }) };
    }

    if (method === 'resources/list') {
      return { status: 200, payload: makeRpcResult(id, { resources: MCP_RESOURCES }) };
    }

    if (method === 'resources/read') {
      const resourceData = readMcpResource(params.uri);
      if (!resourceData) {
        return {
          status: 200,
          payload: makeRpcError(id, -32602, `Unknown resource URI: ${params.uri}`),
        };
      }
      return {
        status: 200,
        payload: makeRpcResult(id, {
          contents: [
            {
              uri: params.uri,
              mimeType: 'application/json',
              text: JSON.stringify(resourceData, null, 2),
            },
          ],
        }),
      };
    }

    if (method === 'prompts/list') {
      return { status: 200, payload: makeRpcResult(id, { prompts: MCP_PROMPTS }) };
    }

    if (method === 'prompts/get') {
      const promptPayload = getMcpPromptPayload(params.name, params.arguments);
      if (!promptPayload) {
        return {
          status: 200,
          payload: makeRpcError(id, -32602, `Unknown prompt: ${params.name}`),
        };
      }
      return { status: 200, payload: makeRpcResult(id, promptPayload) };
    }
  }

  // Authenticated User-Scoped Tool Execution
  if (method === 'tools/call') {
    const toolName = String(params.name || '').trim();
    const toolArgs = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};

    const knownTool = MCP_TOOLS.find((t) => t.name === toolName);
    if (!knownTool) {
      return {
        status: 200,
        payload: makeRpcError(id, -32602, `Unknown NutriSense MCP tool: "${toolName}"`),
      };
    }

    const isWrite = isWriteToolCall(toolName, toolArgs);
    const auth = await authenticateMcpRequest(req, { isWrite });
    if (!auth.ok) {
      // Return MCP tool-level isError response on 403/503 or HTTP 401/429 when unauthenticated/throttled
      if (auth.status === 401 || auth.status === 429) {
        return {
          status: auth.status,
          retryAfterSec: auth.retryAfterSec,
          isAuthChallenge: auth.status === 401,
          payload: makeRpcError(id, auth.status === 429 ? -32029 : -32001, auth.message, {
            code: auth.code,
          }),
        };
      }
      return {
        status: 200,
        payload: makeRpcResult(id, {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: auth.code, message: auth.message }) }],
        }),
      };
    }

    try {
      const toolOutput = await executeAuthenticatedMcpTool(toolName, toolArgs, auth);
      return {
        status: 200,
        payload: makeRpcResult(id, toolOutput),
      };
    } catch (toolErr) {
      return {
        status: 200,
        payload: makeRpcResult(id, {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'TOOL_EXECUTION_ERROR',
                tool: toolName,
                message: redactMcpSecrets(toolErr?.message || 'Tool execution failed'),
              }),
            },
          ],
        }),
      };
    }
  }

  return {
    status: 200,
    payload: makeRpcError(id, -32601, `Method not found: ${method}`),
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Authorization, X-MCP-Token, X-NutriSense-Token, X-API-Key, Mcp-Session-Id, MCP-Protocol-Version'
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Permissions-Policy', 'interest-cohort=()');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Stateless Streamable HTTP session termination no-op
  if (req.method === 'DELETE') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    const accept = String(req.headers?.accept || '');
    // Per MCP Streamable HTTP spec (2025-03-26): stateless servers without server-push SSE return 405 on GET event-stream
    if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
      return res
        .status(405)
        .setHeader('Allow', 'POST, OPTIONS')
        .json({ error: 'Stateless Streamable HTTP endpoint — send JSON-RPC 2.0 requests via POST.' });
    }

    const shield = checkIpMemoryShield(req, { isDiscovery: true });
    if (!shield.allowed) {
      res.setHeader('Retry-After', String(shield.retryAfterSec));
      return res.status(429).json({ error: shield.message });
    }

    return res.status(200).json({
      server: SERVER_INFO.name,
      version: SERVER_INFO.version,
      status: 'online',
      transport: 'Streamable HTTP (Stateless JSON-RPC 2.0)',
      supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      authMethods: [
        'Authorization: Bearer ns_mcp_<token>',
        'Magic URL: /api/mcp?token=ns_mcp_<token>',
        'Supabase Auth JWT: Authorization: Bearer <jwt>',
      ],
      toolsCount: MCP_TOOLS.length,
      resourcesCount: MCP_RESOURCES.length,
      promptsCount: MCP_PROMPTS.length,
      tools: MCP_TOOLS.map((t) => t.name),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST for JSON-RPC 2.0.' });
  }

  try {
    const rawLength = Number(req.headers?.['content-length'] || 0);
    if (rawLength > MAX_JSON_BODY_BYTES) {
      return res
        .status(413)
        .json(makeRpcError(null, -32600, 'Payload too large (max 64 KB JSON-RPC body).'));
    }

    let parsedBody = req.body;
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_JSON_BODY_BYTES) {
        return res
          .status(413)
          .json(makeRpcError(null, -32600, 'Payload too large (max 64 KB JSON-RPC body).'));
      }
      parsedBody = JSON.parse(req.body);
    }

    // Support JSON-RPC 2.0 batch array as well as single request object
    if (Array.isArray(parsedBody)) {
      if (parsedBody.length === 0 || parsedBody.length > 10) {
        return res
          .status(400)
          .json(makeRpcError(null, -32600, 'Batch requests must contain between 1 and 10 messages.'));
      }
      const responses = [];
      for (const item of parsedBody) {
        const out = await handleSingleRpcMessage(req, item);
        if (out.payload) responses.push(out.payload);
      }
      if (responses.length === 0) {
        return res.status(202).end();
      }
      return res.status(200).json(responses);
    }

    const outcome = await handleSingleRpcMessage(req, parsedBody);
    if (outcome.retryAfterSec) {
      res.setHeader('Retry-After', String(outcome.retryAfterSec));
    }
    if (outcome.isAuthChallenge) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="nutrisense-mcp"');
    }
    if (outcome.status === 202 || !outcome.payload) {
      return res.status(202).end();
    }
    return res.status(outcome.status).json(outcome.payload);
  } catch (err) {
    return res
      .status(400)
      .json(makeRpcError(null, -32700, `Parse or execution error: ${err?.message || 'Invalid JSON'}`));
  }
}
