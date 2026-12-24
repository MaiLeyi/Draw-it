import { parseDdl, type SqlImportOptions, type SqlImportResult } from "@drawit/convert";

interface ParseRequest {
  id: number;
  text: string;
  options: SqlImportOptions;
}

interface ParseResponse {
  id: number;
  ok: boolean;
  result?: SqlImportResult;
  error?: string;
}

const scope = self as unknown as {
  postMessage: (message: ParseResponse) => void;
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null;
};

scope.onmessage = (event) => {
  const { id, text, options } = event.data;
  try {
    scope.postMessage({ id, ok: true, result: parseDdl(text, options) });
  } catch (error) {
    scope.postMessage({ id, ok: false, error: (error as Error).message });
  }
};
