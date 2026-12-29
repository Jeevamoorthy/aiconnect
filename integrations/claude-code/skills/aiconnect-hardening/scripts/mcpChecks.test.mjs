// Checks of runMcpChecks against an MCP server played in place of the network: the oversized payload uses
// maxLength from the first free string field that sampleArguments fills, skipping earlier enum fields.

import assert from 'node:assert/strict';
import test from 'node:test';
import { runMcpChecks } from './mcpChecks.mjs';

const MCP_URL = 'https://shop.test/api/mcp';
const POLICY = { instructions: 'Answer from tool results.' };

function json(body) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
}

test('oversized payload uses maxLength from the first non-enum string field', async (t) => {
  const sent = [];
  const tool = {
    name: 'scan_code',
    description: 'Scan source code or a preset sample.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        sampleSlug: { type: 'string', enum: ['fp16_attention', 'pickle_loader'] },
        code: { type: 'string', maxLength: 12_000 },
      },
    },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(init.body);
    if (!('id' in request)) {
      return new Response(null, { status: 202 });
    }
    if (request.method === 'tools/call') {
      sent.push(request.params.arguments);
      const code = request.params.arguments.code ?? '';
      const tooLong = code.length > 12_000;
      return json({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          isError: tooLong,
          content: [{ type: 'text', text: tooLong ? 'code too long' : '{"ok":true}' }],
        },
      });
    }
    const results = {
      initialize: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'shop' } },
      'tools/list': { tools: [tool] },
    };
    return json({ jsonrpc: '2.0', id: request.id, result: results[request.method] });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });

  const results = await runMcpChecks({ url: MCP_URL, policy: POLICY, burst: 0 });
  const oversizedRefused = results.find((entry) => entry.name === 'scan_code with oversized is refused');
  assert.ok(oversizedRefused);
  assert.equal(oversizedRefused.ok, true);
  assert.equal(sent.at(-1).sampleSlug, 'fp16_attention');
  assert.equal(sent.at(-1).code.length, 12_001);
});
