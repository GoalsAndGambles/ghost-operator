// Run the Scam Exchange MCP server over stdio. Environment:
//   EXCHANGE_URL          base URL of a running Ghost Operator server (default http://localhost:3000)
//   EXCHANGE_PUBLISH_KEY  only for the Scam Watch agent; without it publish_watchlist refuses
// Logs go to stderr because stdout carries the MCP protocol.

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createExchangeClient, createMcpServer } from './mcp.js';

const client = createExchangeClient({
  baseUrl: process.env['EXCHANGE_URL'] ?? 'http://localhost:3000',
  publishKey: process.env['EXCHANGE_PUBLISH_KEY'],
});
const server = createMcpServer(client);
await server.connect(new StdioServerTransport());
console.error('ghost-operator scam exchange MCP server running on stdio');
