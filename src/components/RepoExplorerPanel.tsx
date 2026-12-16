import React, { useEffect, useState } from 'react';
import { Copy, FileCode2, FolderTree } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';

interface RepoFileEntry {
  category: string;
  path: string;
  sizeBytes: number;
}

export const RepoExplorerPanel: React.FC = () => {
  const [files, setFiles] = useState<RepoFileEntry[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);

  const loadFile = async (filePath: string) => {
    setSelectedPath(filePath);
    setLoadingFile(true);
    try {
      const resp = await apiFetch(`/api/v1/repo/file?path=${encodeURIComponent(filePath)}`);
      const data = (await resp.json()) as { content?: string };
      setFileContent(data.content || '');
    } finally {
      setLoadingFile(false);
    }
  };

  useEffect(() => {
    apiFetch('/api/v1/repo/manifest')
      .then((r) => r.json())
      .then((d: { files?: RepoFileEntry[] }) => {
        const list = d.files || [];
        setFiles(list);
        if (list.length > 0) {
          void loadFile(list[0].path);
        }
      })
      .catch(() => setFiles([]));
  }, []);

  const visibleFiles = files.filter(
    (f) => categoryFilter === 'all' || f.category === categoryFilter,
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="lg:col-span-2 p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Android Client, Neon Backend & VPS Infrastructure
            </h1>
            <p className="text-sm text-zinc-400 max-w-2xl">
              Inspect the delivered Kotlin Jetpack Compose WireGuard client, Neon Cloud PostgreSQL Drizzle schema and API, Dockerized WireGuard node agent, and carrier testing guides directly from the repository.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {(['all', 'android', 'backend', 'infrastructure', 'docs'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#F97316] text-white'
                    : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                }`}
              >
                {cat === 'all' ? `All (${files.length})` : cat}
              </button>
            ))}
          </div>
        </div>
        <div className="relative min-h-[160px] bg-zinc-950">
          <img
            src="/src/assets/images/infra_datacenter_rack_1797426640511.jpg"
            alt="QuickConnect CM dedicated WireGuard server infrastructure blades"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2 text-xs font-medium text-zinc-300">
            <FolderTree className="w-4 h-4 text-[#F97316]" /> Deliverable Source Files
          </div>
          <div className="max-h-[540px] overflow-y-auto divide-y divide-zinc-800/50">
            {visibleFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => loadFile(f.path)}
                className={`w-full text-left px-4 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                  selectedPath === f.path
                    ? 'bg-zinc-800/80 text-white'
                    : 'text-zinc-400 hover:bg-zinc-900/50 hover:text-zinc-200'
                }`}
              >
                <span className="font-mono truncate">{f.path}</span>
                <span className="font-mono text-[11px] text-zinc-500 shrink-0 tabular-nums">
                  {(f.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs font-mono text-zinc-200 truncate">
              <FileCode2 className="w-4 h-4 text-[#F97316] shrink-0" />
              <span className="truncate">{selectedPath || 'Select a file to inspect'}</span>
            </div>
            {selectedPath && (
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(fileContent)}
                className="inline-flex items-center gap-1.5 text-xs text-[#F97316] hover:text-[#FB923C] shrink-0"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            )}
          </div>
          <pre className="p-4 text-xs font-mono text-zinc-200 bg-[#0B0D10] overflow-auto max-h-[540px] leading-relaxed">
            {loadingFile ? 'Loading source file...' : fileContent}
          </pre>
        </div>
      </div>
    </div>
  );
};
