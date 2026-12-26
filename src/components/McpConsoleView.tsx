import { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Play, RefreshCw } from 'lucide-react';
import type { CartSummary, McpToolDefinition, UserProfile } from '../types/domain';
import type { McpMetaResponse } from '../lib/api';
import { api } from '../lib/api';

interface McpConsoleViewProps {
  user: UserProfile;
  mcpToken: string;
  mcpEndpoint: string;
  onTokenRotated: (payload: { user: UserProfile; mcpToken: string }) => void;
  onCartUpdated: (cart: CartSummary) => void;
  onOrdersChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function McpConsoleView({
  user,
  mcpToken,
  mcpEndpoint,
  onTokenRotated,
  onCartUpdated,
  onOrdersChanged,
  onNotify,
}: McpConsoleViewProps) {
  const [meta, setMeta] = useState<McpMetaResponse | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'claude' | 'chatgpt' | 'curl'>('claude');

  // Interactive tool runner
  const [selectedTool, setSelectedTool] = useState<McpToolDefinition | null>(null);
  const [argsJson, setArgsJson] = useState('{}');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [rpcRunning, setRpcRunning] = useState(false);
  const [rpcOutput, setRpcOutput] = useState<{
    status: number;
    durationMs: number;
    sessionId: string | null;
    body: unknown;
  } | null>(null);

  useEffect(() => {
    api
      .mcpMeta()
      .then((data) => {
        setMeta(data);
        const searchTool = data.tools.find((t) => t.name === 'search_dishes') ?? data.tools[0];
        if (searchTool) {
          setSelectedTool(searchTool);
          setArgsJson(
            searchTool.name === 'search_dishes'
              ? JSON.stringify(
                  {
                    city: user.city,
                    veg_only: true,
                    spice_level: 'spicy',
                    max_price: 300,
                    max_delivery_minutes: 30,
                    exclude_allergens: ['peanuts'],
                  },
                  null,
                  2
                )
              : '{}'
          );
        }
      })
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Failed to load MCP schema.', 'error');
      });
  }, []);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1800);
    } catch {
      onNotify('Copy failed — please select and copy manually.', 'error');
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      const res = await api.rotateMcpToken();
      onTokenRotated({ user: res.user, mcpToken: res.mcpToken });
      setShowToken(true);
      onNotify('New MCP Bearer token generated. Previous token revoked.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Token rotation failed.', 'error');
    } finally {
      setRotating(false);
    }
  };

  const handleSelectTool = (tool: McpToolDefinition) => {
    setSelectedTool(tool);
    setRpcOutput(null);
    if (tool.name === 'search_dishes') {
      setArgsJson(
        JSON.stringify(
          {
            city: user.city,
            veg_only: true,
            spice_level: 'spicy',
            max_price: 300,
            max_delivery_minutes: 30,
            exclude_allergens: ['peanuts'],
          },
          null,
          2
        )
      );
    } else if (tool.name === 'add_to_cart') {
      setArgsJson(JSON.stringify({ dish_id: 'dish_blr_101', quantity: 1 }, null, 2));
    } else if (tool.name === 'apply_coupon') {
      setArgsJson(JSON.stringify({ code: 'TWIGGY50' }, null, 2));
    } else if (tool.name === 'place_order') {
      setArgsJson(JSON.stringify({ confirm: false, payment_method: 'UPI' }, null, 2));
    } else if (tool.name === 'get_restaurant_menu') {
      setArgsJson(JSON.stringify({ restaurant_id: 'res_blr_1' }, null, 2));
    } else if (tool.name === 'check_dish_safety') {
      setArgsJson(JSON.stringify({ dish_id: 'dish_blr_202' }, null, 2));
    } else {
      setArgsJson('{}');
    }
  };

  const handleRunTool = async () => {
    if (!selectedTool) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(argsJson || '{}');
    } catch {
      onNotify('Arguments must be valid JSON.', 'error');
      return;
    }

    setRpcRunning(true);
    try {
      const response = await api.callMcpRpc(
        mcpToken,
        {
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: { name: selectedTool.name, arguments: parsedArgs },
        },
        sessionId
      );
      setRpcOutput(response);
      if (response.sessionId) setSessionId(response.sessionId);

      // Keep UI cart & orders synced after real MCP mutations
      if (
        ['add_to_cart', 'update_cart_item', 'clear_cart', 'apply_coupon', 'place_order'].includes(
          selectedTool.name
        )
      ) {
        const fresh = await api.getCart();
        onCartUpdated(fresh.cart);
        if (selectedTool.name === 'place_order') {
          await onOrdersChanged();
        }
      }
      if (['advance_order_status', 'cancel_order'].includes(selectedTool.name)) {
        await onOrdersChanged();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'MCP request failed.', 'error');
    } finally {
      setRpcRunning(false);
    }
  };

  const handleRunInitialize = async () => {
    setRpcRunning(true);
    try {
      const response = await api.callMcpRpc(mcpToken, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: meta?.protocolVersion || '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'twiggy-web-inspector', version: '1.0.0' },
        },
      });
      setRpcOutput(response);
      if (response.sessionId) setSessionId(response.sessionId);
    } finally {
      setRpcRunning(false);
    }
  };

  const maskedToken = `${mcpToken.slice(0, 12)}••••••••••••••••••••${mcpToken.slice(-4)}`;
  const effectiveEndpoint = mcpEndpoint || `${window.location.origin}/mcp`;

  const snippets = {
    claude: JSON.stringify(
      {
        mcpServers: {
          twiggy: {
            url: effectiveEndpoint,
            headers: {
              Authorization: `Bearer ${showToken ? mcpToken : '<YOUR_TWIGGY_MCP_TOKEN>'}`,
            },
          },
        },
      },
      null,
      2
    ),
    chatgpt: `Server URL: ${effectiveEndpoint}\nTransport: Streamable HTTP\nAuth Header: Authorization: Bearer ${showToken ? mcpToken : '<YOUR_TWIGGY_MCP_TOKEN>'}\nDiscovery: ${effectiveEndpoint.replace(/\/mcp$/, '')}/.well-known/mcp.json`,
    curl: `curl -X POST ${effectiveEndpoint} \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -H "Authorization: Bearer ${showToken ? mcpToken : '<YOUR_TWIGGY_MCP_TOKEN>'}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF9F7]">
      <div className="mx-auto max-w-5xl space-y-8 px-6 py-8">
        {/* Heading */}
        <div className="border-b border-[#E7E3DC] pb-6">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#141210] sm:text-3xl">
            Remote MCP server
          </h1>
          <p className="mt-1 text-sm text-[#5C564F]">
            Connect Claude, ChatGPT, Gemini CLI, or any Streamable HTTP client using your per-user Bearer token.
          </p>
        </div>

        {/* Endpoint & Token panel */}
        <section className="rounded-xl border border-[#E7E3DC] bg-white p-6 space-y-5">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-medium text-[#736C64]">
                Streamable HTTP endpoint
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-[#141210]">
                  {effectiveEndpoint}
                </span>
                <button
                  type="button"
                  onClick={() => copyText('endpoint', effectiveEndpoint)}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#5C564F] hover:text-[#141210]"
                >
                  {copiedKey === 'endpoint' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'endpoint' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#736C64]">
                <span>Per-user Bearer token ({user.email})</span>
                <button
                  type="button"
                  disabled={rotating}
                  onClick={handleRotate}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#D9480F] hover:text-[#B83B0A]"
                >
                  <RefreshCw className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`} />
                  <span>Rotate</span>
                </button>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-[#141210]">
                  {showToken ? mcpToken : maskedToken}
                </span>
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="text-[#5C564F] hover:text-[#141210]"
                  aria-label={showToken ? 'Hide token' : 'Reveal token'}
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('token', mcpToken)}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#5C564F] hover:text-[#141210]"
                >
                  {copiedKey === 'token' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'token' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Client snippets */}
          <div className="border-t border-[#EFECE6] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-1 rounded-lg bg-[#FAF9F7] p-1 border border-[#E7E3DC]">
                {(['claude', 'chatgpt', 'curl'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSnippetTab(tab)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors capitalize ${
                      snippetTab === tab
                        ? 'bg-white text-[#141210] shadow-xs'
                        : 'text-[#5C564F] hover:text-[#141210]'
                    }`}
                  >
                    {tab === 'curl' ? 'curl' : tab === 'claude' ? 'Claude / MCP JSON' : 'ChatGPT / Remote'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyText('snippet', snippets[snippetTab])}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C564F] hover:text-[#141210]"
              >
                {copiedKey === 'snippet' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'snippet' ? 'Copied' : 'Copy config'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-[#E7E3DC] bg-[#141210] p-4 font-mono text-xs leading-relaxed text-[#F5F2EC]">
              {snippets[snippetTab]}
            </pre>
          </div>
        </section>

        {/* Live Tool Runner */}
        <section className="rounded-xl border border-[#E7E3DC] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E3DC] px-6 py-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#141210]">
                Live JSON-RPC tool tester ({meta?.tools.length ?? 0} tools)
              </h2>
              <p className="text-xs text-[#5C564F]">
                Sends real authenticated <span className="font-mono">POST /mcp</span> requests using your Bearer token.
              </p>
            </div>
            <button
              type="button"
              disabled={rpcRunning}
              onClick={handleRunInitialize}
              className="rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141210] hover:bg-[#EFECE6]"
            >
              Test initialize handshake
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Tool list */}
            <div className="max-h-[460px] overflow-y-auto border-b border-[#E7E3DC] lg:col-span-4 lg:border-b-0 lg:border-r">
              {meta?.tools.map((tool) => {
                const active = selectedTool?.name === tool.name;
                return (
                  <button
                    key={tool.name}
                    type="button"
                    onClick={() => handleSelectTool(tool)}
                    className={`flex w-full flex-col border-b border-[#EFECE6] px-4 py-3 text-left transition-colors ${
                      active ? 'bg-[#FFF8F5]' : 'hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-xs font-medium ${active ? 'text-[#D9480F]' : 'text-[#141210]'}`}>
                        {tool.name}
                      </span>
                      <span className="text-[11px] text-[#736C64]">{tool.safetyCategory}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#736C64]">
                      {tool.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Runner panel */}
            <div className="flex flex-col p-6 lg:col-span-8 space-y-4">
              {selectedTool && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-sm font-semibold text-[#141210]">
                        {selectedTool.name}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#5C564F]">
                        {selectedTool.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={rpcRunning}
                      onClick={handleRunTool}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#D9480F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B83B0A] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{rpcRunning ? 'Running...' : 'Run via /mcp'}</span>
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-medium text-[#736C64]">Arguments (JSON)</div>
                    <textarea
                      value={argsJson}
                      onChange={(e) => setArgsJson(e.target.value)}
                      rows={6}
                      className="w-full rounded-lg border border-[#DDD7CD] bg-[#FAF9F7] p-3 font-mono text-xs leading-relaxed text-[#141210] focus:border-[#D9480F] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {rpcOutput && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C564F]">
                        <span className="font-mono tabular-nums">
                          HTTP {rpcOutput.status} · {rpcOutput.durationMs}ms
                        </span>
                        {rpcOutput.sessionId && (
                          <span className="font-mono text-[11px] text-[#736C64] truncate">
                            Mcp-Session-Id: {rpcOutput.sessionId}
                          </span>
                        )}
                      </div>
                      <pre className="max-h-72 overflow-auto rounded-lg border border-[#E7E3DC] bg-[#141210] p-4 font-mono text-[11px] leading-relaxed text-[#F5F2EC]">
                        {JSON.stringify(rpcOutput.body, null, 2)}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Resources & Prompts */}
        {meta && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="rounded-xl border border-[#E7E3DC] bg-white p-5">
              <h3 className="font-display text-base font-semibold text-[#141210]">
                MCP Resources ({meta.resources.length})
              </h3>
              <div className="mt-3 divide-y divide-[#EFECE6]">
                {meta.resources.map((r) => (
                  <div key={r.uri} className="py-2.5">
                    <div className="font-mono text-xs font-medium text-[#141210]">{r.uri}</div>
                    <div className="mt-0.5 text-xs text-[#5C564F]">{r.description}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-[#E7E3DC] bg-white p-5">
              <h3 className="font-display text-base font-semibold text-[#141210]">
                MCP Prompts ({meta.prompts.length})
              </h3>
              <div className="mt-3 divide-y divide-[#EFECE6]">
                {meta.prompts.map((p) => (
                  <div key={p.name} className="py-2.5">
                    <div className="font-mono text-xs font-medium text-[#141210]">{p.name}</div>
                    <div className="mt-0.5 text-xs text-[#5C564F]">{p.description}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
