declare module '@easyops-cn/docusaurus-search-local/dist/client/client/theme/searchByWorker' {
  export function searchByWorker(baseUrl: string, context: string, input: string, limit: number):
    Promise<import('./results').Hit[]>;
}
