import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowUpRight, ExternalLink, Filter, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import type {
  MarketplaceCatalogItem,
  MarketplaceKind,
  MarketplaceResearchSkillFile,
} from '../../services/marketplace.service';
import { marketplaceService } from '../../services/marketplace.service';
import './MarketplacePublicPage.css';

const sectionDelay = (index: number) => ({ duration: 0.36, delay: 0.08 * index });
const AUTH_LOGIN_URL = 'https://thenewfuse.com/auth/login';
const AUTH_REGISTER_URL = 'https://thenewfuse.com/auth/register';

const KIND_LABELS: Record<MarketplaceKind, string> = {
  agent: 'Complete Agents',
  prompt: 'Prompts',
  skill: 'Skills',
  mcp_server: 'MCP Servers',
  workflow: 'Workflows',
  experience: 'Experiences',
  agent_template: 'Agent Templates',
  model: 'Models',
};


type PriceFilter = 'all' | 'free' | 'paid';
type SortMode = 'featured' | 'rating' | 'runs' | 'newest' | 'price_low' | 'price_high';

function normalize(text: string | undefined): string {
  return (text || '').trim().toLowerCase();
}

function isAbsoluteUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function toDisplayType(item: MarketplaceCatalogItem): string {
  const category = normalize(item.category);
  const tagSet = new Set((item.tags || []).map((tag) => normalize(tag)));
  if (tagSet.has('nft') || category === 'nft') return 'NFTs';
  if (tagSet.has('course') || tagSet.has('education') || category === 'education') return 'Courses';
  return KIND_LABELS[item.kind] || item.kind.replace('_', ' ');
}

export default function MarketplacePublicPage() {
  const { isAuthenticated } = useAuth();
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | MarketplaceKind>('all');
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('featured');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Deep-link consumer: /marketplace?item=<id> opens the read-only detail
  // view for a catalog item (used by items without a launch target).
  useEffect(() => {
    const itemId = new URLSearchParams(window.location.search).get('item');
    if (itemId) {
      setSelectedItemId(itemId);
    }
  }, []);

  const closeDetail = () => {
    setSelectedItemId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('item')) {
      url.searchParams.delete('item');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['marketplace-public-catalog'],
    queryFn: () => marketplaceService.getCatalog({ status: 'published', limit: 200, offset: 0 }),
    staleTime: 60_000,
  });
  const { data: researchSources, isLoading: researchSourcesLoading } = useQuery({
    queryKey: ['marketplace-research-sources'],
    queryFn: () => marketplaceService.getResearchSources(8),
    staleTime: 60_000,
  });
  const { data: researchSkillFiles, isLoading: researchSkillFilesLoading } = useQuery({
    queryKey: ['marketplace-research-skill-files'],
    queryFn: () => marketplaceService.searchResearchSkillFiles({ limit: 12, offset: 0 }),
    staleTime: 60_000,
  });

  const items = data?.items ?? [];
  const catalogUnavailable = isError || (!isLoading && items.length === 0);
  const sourceGroups = researchSources?.categories || [];
  const skillFileItems = researchSkillFiles?.items || [];

  const categories = useMemo(() => {
    const unique = new Set<string>();
    items.forEach((item) => {
      if (item.category) unique.add(item.category);
    });
    return ['all', ...Array.from(unique).sort((a, b) => a.localeCompare(b))];
  }, [items]);

  const filteredAndSorted = useMemo(() => {
    const q = normalize(query);

    const filtered = items.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (priceFilter === 'free' && (item.pricePerRun || 0) > 0) return false;
      if (priceFilter === 'paid' && (item.pricePerRun || 0) <= 0) return false;
      if (categoryFilter !== 'all' && normalize(item.category) !== normalize(categoryFilter))
        return false;

      if (!q) return true;

      const searchBlob = [
        item.name,
        item.description,
        item.category,
        ...(item.tags || []),
        ...(item.capabilities || []),
        toDisplayType(item),
      ]
        .join(' ')
        .toLowerCase();

      return searchBlob.includes(q);
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortMode === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (sortMode === 'runs') return (b.totalRuns || 0) - (a.totalRuns || 0);
      if (sortMode === 'newest') return +new Date(b.updatedAt) - +new Date(a.updatedAt);
      if (sortMode === 'price_low') return (a.pricePerRun || 0) - (b.pricePerRun || 0);
      if (sortMode === 'price_high') return (b.pricePerRun || 0) - (a.pricePerRun || 0);

      // featured
      const scoreA =
        (a.rating || 0) * 0.45 + (a.successRate || 0) * 0.35 + Math.log1p(a.totalRuns || 0);
      const scoreB =
        (b.rating || 0) * 0.45 + (b.successRate || 0) * 0.35 + Math.log1p(b.totalRuns || 0);
      return scoreB - scoreA;
    });

    return sorted;
  }, [items, kindFilter, priceFilter, sortMode, categoryFilter, query]);

  const kinds = useMemo(() => {
    return ['all', ...Object.keys(KIND_LABELS)] as Array<'all' | MarketplaceKind>;
  }, []);

  const displayTypeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => {
      const key = toDisplayType(item);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const formatPrice = (item: MarketplaceCatalogItem): string => {
    const value = item.pricePerRun || 0;
    if (value <= 0) return 'Free';
    return `$${value.toFixed(2)} / run`;
  };

  const resolveItemHref = (item: MarketplaceCatalogItem): string => {
    if (item.launchUrl && item.launchUrl.trim().length > 0) {
      return item.launchUrl;
    }
    // Items without a launch target open their in-page detail view; the link
    // never depends on sign-in state and never routes to the login page.
    return `/marketplace?item=${encodeURIComponent(item.id)}`;
  };

  const selectedItem = selectedItemId
    ? (items.find((item) => item.id === selectedItemId) ?? null)
    : null;

  const formatOneTimePrice = (item: MarketplaceCatalogItem): string | null => {
    if (item.price && typeof item.price.amount === 'number') {
      return `$${item.price.amount.toFixed(2)} one-time (${item.price.currency || 'USD'})`;
    }
    if (typeof item.priceOneTimeAmount === 'number' && item.priceOneTimeAmount > 0) {
      return `$${item.priceOneTimeAmount.toFixed(2)} one-time (${item.priceCurrency || 'USD'})`;
    }
    return null;
  };

  const formatRoyaltySplit = (item: MarketplaceCatalogItem): string | null => {
    const splits = (item.royaltySplitBps || []).filter((split) => split && split.party);
    if (splits.length === 0) return null;
    return splits
      .map((split) => `${split.party}: ${(split.bps / 100).toFixed(split.bps % 100 === 0 ? 0 : 1)}%`)
      .join(' · ');
  };

  const getSkillSnippet = (file: MarketplaceResearchSkillFile): string => {
    return (file.snippet || file.content || '').replace(/\s+/g, ' ').trim().slice(0, 260);
  };

  const handleSelectInventoryClass = (typeName: string) => {
    const matchedEntry = (Object.entries(KIND_LABELS) as Array<[MarketplaceKind, string]>).find(
      ([, label]) => label === typeName
    );
    setCategoryFilter('all');
    setPriceFilter('all');
    if (matchedEntry) {
      setKindFilter(matchedEntry[0]);
      setQuery('');
    } else if (typeName === 'NFTs') {
      setKindFilter('all');
      setQuery('nft');
    } else if (typeName === 'Courses') {
      setKindFilter('all');
      setQuery('course');
    } else {
      setKindFilter('all');
      setQuery(typeName);
    }
    document.getElementById('marketplace-catalog')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="marketplace-public">
      <div className="mp-bg-grid" />
      <div className="mp-bg-gradient" />

      <section className="mp-hero">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={sectionDelay(0)}
        >
          <p className="mp-kicker">The New Fuse • AI Assets Marketplace</p>
          <h1>
            The AI Agent resource
            <br />
            <span>marketplace for TNF.</span>
          </h1>
          <p className="mp-subhead">
            Find free and paid assets across the full AI Agent stack: complete agents, prompts,
            skills, MCP servers, workflows, templates, models, courses, and collectible assets.
          </p>
          {isError && (
            <div className="mp-subhead" role="alert">
              <p>
                Live catalog is temporarily unavailable
                {error instanceof Error ? `: ${error.message}` : '.'} No fallback listings are
                shown.
              </p>
              <button
                type="button"
                className="mp-btn mp-btn-ghost"
                style={{ marginTop: '0.5rem' }}
                onClick={() => refetch()}
              >
                Retry
              </button>
            </div>
          )}
          {!isError && catalogUnavailable && (
            <p className="mp-subhead">No published marketplace items are available yet.</p>
          )}
          {/* Auth CTAs only make sense for signed-out visitors; the header
              already reports the session when one exists (Finding 52). */}
          {!isAuthenticated && (
            <div className="mp-cta-row">
              <a href={AUTH_LOGIN_URL} className="mp-btn mp-btn-primary">
                Sign in to TNF
              </a>
              <a href={AUTH_REGISTER_URL} className="mp-btn mp-btn-ghost">
                Create account
              </a>
            </div>
          )}
        </motion.div>
      </section>

      <section id="marketplace-skill-files" className="mp-featured mp-catalog">
        <div className="mp-section-title">
          <h2>Live skill files</h2>
          <span className="mp-result-count">
            {researchSkillFiles?.total || 0} indexed skill files
          </span>
        </div>

        <div className="mp-cards">
          {skillFileItems.map((file, idx) => (
            <motion.a
              key={`${file.id}-${file.fileUrl}`}
              href={file.fileUrl}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={sectionDelay(idx)}
              className="mp-item"
              target="_blank"
              rel="noreferrer"
            >
              <div className="mp-item-top">
                <span>{file.categoryName || 'Skill file'}</span>
                <strong>{file.title || file.filePath || 'Open file'}</strong>
              </div>
              <h3>{file.sourceName || file.repoUrl || 'Source repository'}</h3>
              <p>{getSkillSnippet(file) || 'Skill content preview unavailable.'}</p>
              <div className="mp-item-tags">
                {file.filePath && <span>{file.filePath}</span>}
                {file.tags && <span>{file.tags}</span>}
              </div>
              <div className="mp-item-meta">
                <span>{file.license || 'License: upstream repo'}</span>
                <span>
                  {file.createdAt ? new Date(file.createdAt).toLocaleDateString() : 'Unknown date'}
                </span>
              </div>
              <div className="mp-item-cta">
                <span>Open skill file</span>
                <ArrowUpRight size={14} />
              </div>
            </motion.a>
          ))}
          {!researchSkillFilesLoading && skillFileItems.length === 0 && (
            <div className="mp-item mp-item-empty">
              <h3>Skill corpus unavailable</h3>
              <p>Skill file data is not available yet in this environment.</p>
            </div>
          )}
          {researchSkillFilesLoading && (
            <div className="mp-item mp-item-empty">
              <h3>Loading skill corpus...</h3>
              <p>Fetching live skill files from TNF marketplace research APIs.</p>
            </div>
          )}
        </div>
      </section>

      <section id="marketplace-inventory-classes" className="mp-featured mp-catalog">
        <div className="mp-section-title">
          <h2>Inventory classes</h2>
          <span className="mp-result-count">covering TNF AI asset verticals</span>
        </div>
        <div className="mp-chip-group">
          {displayTypeCounts.map(([typeName, count]) => {
            const matchedKind = (
              Object.entries(KIND_LABELS) as Array<[MarketplaceKind, string]>
            ).find(([, label]) => label === typeName)?.[0];
            const isSelected =
              (matchedKind && kindFilter === matchedKind) ||
              (typeName === 'NFTs' && normalize(query) === 'nft') ||
              (typeName === 'Courses' && normalize(query) === 'course');
            return (
              <button
                key={typeName}
                type="button"
                className={`mp-chip ${isSelected ? 'is-active' : ''}`}
                onClick={() => handleSelectInventoryClass(typeName)}
              >
                {typeName} ({count})
              </button>
            );
          })}
        </div>
      </section>

      <section id="marketplace-research-sources" className="mp-featured mp-catalog">
        <div className="mp-section-title">
          <h2>Curated research sources</h2>
          <span className="mp-result-count">live from TNF research corpus</span>
        </div>
        <div className="mp-source-groups">
          {sourceGroups.map((group) => (
            <article key={group.id} className="mp-source-group">
              <h3>{group.name}</h3>
              <ul>
                {group.sources.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noreferrer">
                      <span>{source.name}</span>
                      <ExternalLink size={13} />
                    </a>
                    <p>{source.brief || 'Source tracked in TNF corpus.'}</p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
          {!researchSourcesLoading && sourceGroups.length === 0 && (
            <article className="mp-source-group">
              <h3>Research corpus unavailable</h3>
              <ul>
                <li>
                  <p>Research source data is not available yet in this environment.</p>
                </li>
              </ul>
            </article>
          )}
        </div>
      </section>

      <section id="marketplace-catalog" className="mp-featured mp-catalog">
        <div className="mp-section-title">
          <h2>Marketplace catalog</h2>
          <span className="mp-result-count">{filteredAndSorted.length} results</span>
        </div>

        <div className="mp-toolbar">
          <label className="mp-search">
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search agents, prompts, skills, MCP servers, workflows, NFTs, courses..."
            />
          </label>

          <div className="mp-select-wrap">
            <Filter size={14} />
            <select
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as SortMode)}
              aria-label="Sort resources"
            >
              <option value="featured">Sort: Featured</option>
              <option value="newest">Sort: Newest</option>
              <option value="rating">Sort: Highest rated</option>
              <option value="runs">Sort: Most used</option>
              <option value="price_low">Sort: Price low to high</option>
              <option value="price_high">Sort: Price high to low</option>
            </select>
          </div>
        </div>

        <div className="mp-filters">
          <div className="mp-chip-group">
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className={`mp-chip ${kindFilter === kind ? 'is-active' : ''}`}
                onClick={() => setKindFilter(kind)}
              >
                {kind === 'all' ? 'All Types' : KIND_LABELS[kind]}
              </button>
            ))}
          </div>

          <div className="mp-chip-group">
            {(['all', 'free', 'paid'] as PriceFilter[]).map((value) => (
              <button
                key={value}
                type="button"
                className={`mp-chip ${priceFilter === value ? 'is-active' : ''}`}
                onClick={() => setPriceFilter(value)}
              >
                {value === 'all' ? 'All Pricing' : value === 'free' ? 'Free' : 'Paid'}
              </button>
            ))}
          </div>

          <div className="mp-select-wrap">
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Category filter"
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category === 'all' ? 'All Categories' : category}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isError && (
          <div className="mp-item mp-item-empty" role="alert">
            <h3>Live catalog unavailable</h3>
            <p>
              The live marketplace catalog could not be loaded
              {error instanceof Error ? `: ${error.message}` : '.'} No fallback listings are
              shown.
            </p>
            <button type="button" className="mp-btn mp-btn-primary" onClick={() => refetch()}>
              Retry
            </button>
          </div>
        )}

        <div className="mp-cards">
          {filteredAndSorted.map((item, idx) => (
            <motion.a
              key={item.id}
              href={resolveItemHref(item)}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={sectionDelay(idx)}
              className="mp-item"
              target={item.launchUrl && isAbsoluteUrl(item.launchUrl) ? '_blank' : undefined}
              rel={item.launchUrl && isAbsoluteUrl(item.launchUrl) ? 'noreferrer' : undefined}
            >
              <div className="mp-item-top">
                <span>{toDisplayType(item)}</span>
                <strong>{formatPrice(item)}</strong>
              </div>
              <h3>{item.name}</h3>
              <p>{item.description}</p>
              <div className="mp-item-tags">
                {(item.tags || []).slice(0, 3).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
                {(!item.tags || item.tags.length === 0) && (
                  <span>{item.category || 'General'}</span>
                )}
              </div>
              <div className="mp-item-meta">
                <span>Rating {(item.rating || 0).toFixed(1)}</span>
                <span>{(item.totalRuns || 0).toLocaleString()} runs</span>
                <span>{item.successRate || 0}% success</span>
              </div>
              <div className="mp-item-cta">
                <span>{item.launchUrl ? 'Open resource' : 'View details'}</span>
                <ArrowUpRight size={14} />
              </div>
            </motion.a>
          ))}
          {!isLoading && filteredAndSorted.length === 0 && (
            <div className="mp-item mp-item-empty">
              <h3>No resources matched the current filters.</h3>
              <p>Adjust search, type, category, or pricing to broaden the result set.</p>
            </div>
          )}
          {isLoading && (
            <div className="mp-item mp-item-empty">
              <h3>Loading marketplace catalog...</h3>
              <p>Fetching published resource listings from TNF marketplace APIs.</p>
            </div>
          )}
        </div>
      </section>

      {selectedItem && (
        <div className="mp-modal-overlay" onClick={closeDetail}>
          <div
            className="mp-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedItem.name} details`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="mp-modal-close"
              onClick={closeDetail}
              aria-label="Close details"
            >
              <X size={16} />
            </button>
            <div className="mp-item-top">
              <span>{toDisplayType(selectedItem)}</span>
              <strong>{formatPrice(selectedItem)}</strong>
            </div>
            <h2>{selectedItem.name}</h2>
            <p className="mp-modal-desc">{selectedItem.description}</p>
            <dl className="mp-modal-fields">
              <div>
                <dt>Category</dt>
                <dd>{selectedItem.category || 'General'}</dd>
              </div>
              {selectedItem.version && (
                <div>
                  <dt>Version</dt>
                  <dd>{selectedItem.version}</dd>
                </div>
              )}
              {formatOneTimePrice(selectedItem) && (
                <div>
                  <dt>Price</dt>
                  <dd>{formatOneTimePrice(selectedItem)}</dd>
                </div>
              )}
              {selectedItem.license && (
                <div>
                  <dt>License</dt>
                  <dd>{selectedItem.license}</dd>
                </div>
              )}
              {formatRoyaltySplit(selectedItem) && (
                <div>
                  <dt>Royalty split</dt>
                  <dd>{formatRoyaltySplit(selectedItem)}</dd>
                </div>
              )}
              {((selectedItem.rating || 0) > 0 ||
                (selectedItem.totalRuns || 0) > 0 ||
                (selectedItem.successRate || 0) > 0) && (
                <div>
                  <dt>Rating</dt>
                  <dd>
                    {(selectedItem.rating || 0).toFixed(1)} · {(selectedItem.totalRuns || 0).toLocaleString()}{' '}
                    runs · {selectedItem.successRate || 0}% success
                  </dd>
                </div>
              )}
              {selectedItem.createdBy && (
                <div>
                  <dt>Published by</dt>
                  <dd>{selectedItem.createdBy}</dd>
                </div>
              )}
            </dl>
            {(selectedItem.tags || []).length > 0 && (
              <div className="mp-item-tags">
                {(selectedItem.tags || []).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            )}
            {(selectedItem.capabilities || []).length > 0 && (
              <div className="mp-modal-block">
                <h3>Capabilities</h3>
                <ul>
                  {(selectedItem.capabilities || []).map((capability) => (
                    <li key={capability}>{capability}</li>
                  ))}
                </ul>
              </div>
            )}
            {selectedItem.package && (selectedItem.package.contents || []).length > 0 && (
              <div className="mp-modal-block">
                <h3>Package contents</h3>
                <ul>
                  {(selectedItem.package.contents || [])
                    .filter((entry) => entry.path)
                    .map((entry) => (
                      <li key={`${entry.role}-${entry.path}`}>
                        <span className="mp-modal-role">{entry.role}</span> {entry.path}
                        {entry.mediaType ? ` (${entry.mediaType})` : ''}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      <section className="mp-footnote">
        <Sparkles size={14} />
        <p>
          Single marketplace surface for TNF: complete agents, prompts, skills, MCP servers,
          workflows, models, educational assets, and monetizable artifacts.
        </p>
      </section>
    </div>
  );
}
