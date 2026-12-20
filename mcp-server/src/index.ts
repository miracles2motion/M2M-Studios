/**
 * @m2m-studio/mcp-server entry point.
 *
 *   npx tsx src/index.ts            # stdio (default)
 *   npx tsx src/index.ts --http     # Streamable HTTP on POST /mcp (default port 8787)
 *   npx tsx src/index.ts --http --port 9000
 */
import { createMcpHttpServer, startStdioServer } from './server';

const httpMode = process.argv.includes('--http');
const portFlag = process.argv.indexOf('--port');
const port = portFlag > 0 && process.argv[portFlag + 1] ? Number(process.argv[portFlag + 1]) : 8787;

if (httpMode) {
  const server = createMcpHttpServer();
  server.listen(port, '0.0.0.0', () => {
    // stdout is reserved for the MCP protocol on stdio transports; HTTP mode logs safely.
    console.error(`M2M MCP server (Streamable HTTP) listening on http://0.0.0.0:${port}/mcp`);
  });
} else {
  await startStdioServer();
}
