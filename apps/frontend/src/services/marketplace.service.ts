import axios from 'axios';
import { API_BASE } from '../config/api-base';

/** Every marketplace request must settle; without a timeout a stalled gateway hangs the UI indefinitely. */
const MARKETPLACE_REQUEST_TIMEOUT_MS = 10_000;

export type MarketplaceKind =
  | 'experience'
  | 'workflow'
  | 'mcp_server'
  | 'skill'
  | 'prompt'
  | 'agent_template'
  | 'agent'
  | 'model';

export type MarketplacePublicationStatus = 'draft' | 'review' | 'published' | 'archived';

export interface MarketplacePrice {
  model: string;
  amount: number;
  currency: string;
}

export interface MarketplaceRoyaltySplit {
  party: string;
  bps: number;
}

export interface MarketplacePackageContent {
  path: string;
  role: string;
  mediaType?: string;
  sizeBytes?: number;
}

export interface MarketplacePackage {
  contents: MarketplacePackageContent[];
}

export interface MarketplaceCatalogItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: MarketplaceKind;
  category: string;
  tags: string[];
  capabilities: string[];
  rating: number;
  totalRuns: number;
  successRate: number;
  pricePerRun: number;
  status: 'online' | 'busy' | 'offline';
  publicationStatus: MarketplacePublicationStatus;
  launchUrl?: string;
  avatarUrl?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  // Detail fields carried by the catalog payload for items without a launch
  // target (e.g. departments and skills); consumed by the public detail view.
  priceOneTimeAmount?: number | null;
  priceCurrency?: string;
  price?: MarketplacePrice | null;
  license?: string | null;
  royaltySplitBps?: MarketplaceRoyaltySplit[];
  package?: MarketplacePackage | null;
  version?: string;
}

export interface MarketplaceCatalogResponse {
  items: MarketplaceCatalogItem[];
  total: number;
}

export interface MarketplaceCatalogQuery {
  kind?: MarketplaceKind;
  status?: MarketplacePublicationStatus;
  category?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface MarketplaceResearchCountsResponse {
  available: boolean;
  counts: {
    categories: number;
    sources: number;
    sourceLinks: number;
    prompts: number;
    artifacts: number;
  };
  error?: string;
}

export interface MarketplaceResearchSourcesResponse {
  available: boolean;
  categories: Array<{
    id: number;
    name: string;
    sources: Array<{
      id: number;
      name: string;
      url: string;
      brief: string | null;
    }>;
  }>;
  error?: string;
}

export interface MarketplaceResearchSkillCountsResponse {
  available: boolean;
  counts: {
    categories: number;
    sources: number;
    sourceLinks: number;
    files: number;
  };
  error?: string;
}

export interface MarketplaceResearchSkillSourcesResponse {
  available: boolean;
  categories: Array<{
    id: number;
    name: string;
    sources: Array<{
      id: number;
      name: string;
      url: string;
      brief: string | null;
    }>;
  }>;
  error?: string;
}

export interface MarketplaceResearchSkillFile {
  id: number;
  sourceId: number;
  sourceName: string | null;
  categoryName: string | null;
  repoUrl: string | null;
  fileUrl: string;
  filePath: string | null;
  title: string | null;
  content: string;
  snippet: string;
  license: string | null;
  tags: string | null;
  createdAt: string | null;
}

export interface MarketplaceResearchSkillFilesResponse {
  available: boolean;
  items: MarketplaceResearchSkillFile[];
  total: number;
  error?: string;
}

class MarketplaceService {
  async getCatalog(params?: MarketplaceCatalogQuery): Promise<MarketplaceCatalogResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/catalog`, {
      params,
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async getExperiences(params?: {
    status?: MarketplacePublicationStatus;
  }): Promise<MarketplaceCatalogResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/experiences`, {
      params,
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async getResearchCounts(): Promise<MarketplaceResearchCountsResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/research/counts`, {
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async getResearchSources(limitPerCategory = 8): Promise<MarketplaceResearchSourcesResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/research/sources`, {
      params: { limitPerCategory },
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async getResearchSkillCounts(): Promise<MarketplaceResearchSkillCountsResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/research/skills/counts`, {
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async getResearchSkillSources(
    limitPerCategory = 8
  ): Promise<MarketplaceResearchSkillSourcesResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/research/skills/sources`, {
      params: { limitPerCategory },
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async searchResearchSkillFiles(params?: {
    q?: string;
    sourceId?: number;
    limit?: number;
    offset?: number;
  }): Promise<MarketplaceResearchSkillFilesResponse> {
    const response = await axios.get(`${API_BASE}/marketplace/research/skills/files`, {
      params,
      timeout: MARKETPLACE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  }

  async submitExperience(input: {
    name: string;
    description: string;
    category: string;
    launchUrl?: string;
    tags?: string[];
    createdBy?: string;
  }): Promise<MarketplaceCatalogItem> {
    const response = await axios.post(`${API_BASE}/marketplace/experiences/submit`, input);
    return response.data;
  }

  async submitCatalogItem(input: {
    name: string;
    description: string;
    kind: MarketplaceKind;
    category: string;
    launchUrl?: string;
    tags?: string[];
    capabilities?: string[];
    createdBy?: string;
  }): Promise<MarketplaceCatalogItem> {
    const response = await axios.post(`${API_BASE}/marketplace/catalog/submit`, input);
    return response.data;
  }

  async updatePublicationStatus(
    id: string,
    input: { toStatus: MarketplacePublicationStatus; moderatedBy?: string }
  ): Promise<MarketplaceCatalogItem> {
    const response = await axios.post(
      `${API_BASE}/marketplace/catalog/${id}/publication-status`,
      input
    );
    return response.data;
  }
}

export const marketplaceService = new MarketplaceService();
export default marketplaceService;
