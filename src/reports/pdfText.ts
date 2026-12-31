/** Leitura do conteúdo de um PDF gerado pelo app, para os testes conferirem o que foi impresso. */
async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new TextDecoder("windows-1252").decode(await new Response(stream).arrayBuffer());
}

/** Comandos de desenho de cada página, na ordem. */
export async function pdfStreams(pdf: Blob): Promise<string[]> {
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const raw = new TextDecoder("windows-1252").decode(bytes);
  const pages: string[] = [];
  for (const match of raw.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const page = await inflate(bytes.slice(start, start + Number(match[1])));
    if (/\bTj\b/.test(page)) pages.push(page);
  }
  return pages;
}

/** Textos impressos em cada página, na ordem em que foram escritos. */
export async function pdfText(pdf: Blob): Promise<string[][]> {
  return (await pdfStreams(pdf)).map(page =>
    [...page.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(match => match[1]!.replace(/\\(.)/g, "$1")),
  );
}
