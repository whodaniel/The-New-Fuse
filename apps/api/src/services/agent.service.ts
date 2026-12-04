/**
 * Agent Service - Updated for Drizzle ORM compatibility
 * Manages AI agent lifecycle and operations.
 *
 * Note: This service integrates with the 'Agent Swarm' modules in apps/casin8-games/swarm
 * to provide agent crafting (strategy profiles) and nurturing (performance tracking)
 * scoped to the user's Workspace context.
 */
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '@the-new-fuse/database';
import {
  AgentCapability,
  AgentResponseDto,
  AgentStatus,
  AgentType,
  CreateAgentDto,
  UpdateAgentDto,
} from '@the-new-fuse/types';
import {
  createLegacyAgent,
  isLegacyAgentSchemaError,
  queryLegacyAgentById,
  queryLegacyAgentsActive,
  queryLegacyAgentsAll,
  queryLegacyAgentsPaginated,
  queryLegacyAgentsSystemAll,
  queryLegacyStatusCounts,
  searchLegacyAgents,
  softDeleteLegacyAgent,
  updateLegacyAgent,
} from './legacy-agent-schema.helper';

@Injectable()
export class AgentService {
  constructor(private db: DatabaseService) {}

  private get agentRepository() {
    return this.db.agents;
  }

  async createAgent(createAgentDto: CreateAgentDto, userId: string): Promise<AgentResponseDto> {
    try {
      if (!userId) {
        throw new BadRequestException('userId is required to create an agent');
      }

      const metadataInput = this.normalizeMetadataInput(createAgentDto.metadata);

      const agentData: any = {
        name: createAgentDto.name,
        type: createAgentDto.type as any,
        description: createAgentDto.description,
        systemPrompt: createAgentDto.systemPrompt,
        capabilities: createAgentDto.capabilities as any,
        config: createAgentDto.configuration as any,
        provider: createAgentDto.provider,
        status: AgentStatus.INACTIVE as any,
        userId: userId,
      };

      let agent: any;
      try {
        agent = await this.agentRepository.create(agentData);
        if (metadataInput) {
          await this.agentRepository.upsertMetadata(agent.id, { metadata: metadataInput });
        }
      } catch (dbError: unknown) {
        if (!isLegacyAgentSchemaError(dbError)) {
          throw dbError;
        }
        agent = await createLegacyAgent(this.db.client, {
          ...agentData,
          metadata: metadataInput,
        });
      }
      return this.mapAgentToResponse({ ...agent, metadata: metadataInput ?? agent?.metadata });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to create agent: ${errorMessage}`);
    }
  }

  private async withLegacyFallback<T>(
    primary: () => Promise<T>,
    fallback: () => Promise<T>
  ): Promise<T> {
    try {
      return await primary();
    } catch (dbError: unknown) {
      if (!isLegacyAgentSchemaError(dbError)) {
        throw dbError;
      }
      return fallback();
    }
  }

  async findAllAgents(
    userId?: string,
    _filters?: any,
    page: number = 1,
    limit: number = 50
  ): Promise<{ data: AgentResponseDto[]; total: number; page: number; limit: number }> {
    try {
      if (userId) {
        const result = await this.withLegacyFallback(
          () => this.agentRepository.findWithPagination(userId, page, limit),
          () => queryLegacyAgentsPaginated(this.db.client, userId, page, limit)
        );
        const enriched = await this.attachMetadata(result.data);
        return {
          data: enriched.map((agent: any) => this.mapAgentToResponse(agent)),
          total: result.total,
          page,
          limit,
        };
      } else {
        // Fallback for system-level or if userId is not provided (should ideally be avoided)
        throw new BadRequestException('userId is required to fetch agents');
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agents: ${errorMessage}`);
    }
  }

  async findAgentById(id: string, userId: string): Promise<AgentResponseDto> {
    try {
      const agent = await this.withLegacyFallback(
        () => this.agentRepository.findByIdWithMetadata(id, userId),
        () => queryLegacyAgentById(this.db.client, id, userId)
      );
      if (!agent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      return this.mapAgentToResponse({
        ...agent,
        metadata: this.extractMetadataValue(agent.metadata),
      });
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agent: ${errorMessage}`);
    }
  }

  async updateAgent(
    id: string,
    updateAgentDto: UpdateAgentDto,
    userId: string
  ): Promise<AgentResponseDto> {
    try {
      let legacyMode = false;
      let existingAgent: any;
      try {
        existingAgent = await this.agentRepository.findByIdWithMetadata(id, userId);
      } catch (dbError: unknown) {
        if (!isLegacyAgentSchemaError(dbError)) {
          throw dbError;
        }
        legacyMode = true;
        existingAgent = await queryLegacyAgentById(this.db.client, id, userId);
      }
      if (!existingAgent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      const updateData: any = {};
      if (updateAgentDto.name !== undefined) updateData.name = updateAgentDto.name;
      if (updateAgentDto.description !== undefined)
        updateData.description = updateAgentDto.description;
      if (updateAgentDto.systemPrompt !== undefined)
        updateData.systemPrompt = updateAgentDto.systemPrompt;
      if (updateAgentDto.configuration !== undefined)
        updateData.config = updateAgentDto.configuration;
      if (updateAgentDto.type !== undefined) updateData.type = updateAgentDto.type;
      if (updateAgentDto.status !== undefined) updateData.status = updateAgentDto.status;
      if (updateAgentDto.capabilities !== undefined)
        updateData.capabilities = updateAgentDto.capabilities;

      let agent: any;
      if (legacyMode) {
        agent = await updateLegacyAgent(this.db.client, id, userId, updateData);
      } else {
        try {
          agent = await this.agentRepository.update(id, userId, updateData);
        } catch (dbError: unknown) {
          if (!isLegacyAgentSchemaError(dbError)) {
            throw dbError;
          }
          legacyMode = true;
          agent = await updateLegacyAgent(this.db.client, id, userId, updateData);
        }
      }
      if (!agent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }
      const metadataInput = this.normalizeMetadataInput(updateAgentDto.metadata);
      const existingMetadata = this.extractMetadataValue(existingAgent.metadata);
      const mergedMetadata = metadataInput
        ? { ...(existingMetadata || {}), ...metadataInput }
        : existingMetadata;
      if (metadataInput && !legacyMode) {
        try {
          await this.agentRepository.upsertMetadata(id, {
            metadata: mergedMetadata,
          });
        } catch (metaErr: unknown) {
          if (!isLegacyAgentSchemaError(metaErr)) {
            throw metaErr;
          }
        }
      }
      return this.mapAgentToResponse({ ...agent, metadata: mergedMetadata });
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to update agent: ${errorMessage}`);
    }
  }

  async deleteAgent(id: string, userId: string): Promise<void> {
    try {
      let legacyMode = false;
      let existingAgent: any;
      try {
        existingAgent = await this.agentRepository.findById(id, userId);
      } catch (dbError: unknown) {
        if (!isLegacyAgentSchemaError(dbError)) {
          throw dbError;
        }
        legacyMode = true;
        existingAgent = await queryLegacyAgentById(this.db.client, id, userId);
      }
      if (!existingAgent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      if (legacyMode) {
        await softDeleteLegacyAgent(this.db.client, id, userId);
        return;
      }
      try {
        await this.agentRepository.softDelete(id, userId);
      } catch (dbError: unknown) {
        if (!isLegacyAgentSchemaError(dbError)) {
          throw dbError;
        }
        await softDeleteLegacyAgent(this.db.client, id, userId);
      }
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to delete agent: ${errorMessage}`);
    }
  }

  async findAgentsByType(
    type: AgentType,
    userId: string,
    _page: number = 1,
    _limit: number = 50
  ): Promise<{ data: AgentResponseDto[]; total: number }> {
    try {
      const agents = await this.withLegacyFallback(
        () => this.agentRepository.findAll(userId, 100),
        () => queryLegacyAgentsAll(this.db.client, userId, 100)
      );
      const enriched = await this.attachMetadata(agents);
      const filteredAgents = enriched.filter((a: any) => a.type === type);

      return {
        data: filteredAgents.map((agent: any) => this.mapAgentToResponse(agent)),
        total: filteredAgents.length,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agents by type: ${errorMessage}`);
    }
  }

  async findAgentsByStatus(status: AgentStatus, userId: string): Promise<AgentResponseDto[]> {
    try {
      const agents = await this.withLegacyFallback(
        () => this.agentRepository.findAll(userId, 100),
        () => queryLegacyAgentsAll(this.db.client, userId, 100)
      );
      const enriched = await this.attachMetadata(agents);
      const filteredAgents = enriched.filter((a: any) => a.status === status);

      return filteredAgents.map((agent: any) => this.mapAgentToResponse(agent));
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agents by status: ${errorMessage}`);
    }
  }

  async findAgentsByUserId(
    userId: string,
    page: number = 1,
    limit: number = 50
  ): Promise<{ data: AgentResponseDto[]; total: number }> {
    try {
      const result = await this.withLegacyFallback(
        () => this.agentRepository.findWithPagination(userId, page, limit),
        () => queryLegacyAgentsPaginated(this.db.client, userId, page, limit)
      );
      const enriched = await this.attachMetadata(result.data);

      return {
        data: enriched.map((agent: any) => this.mapAgentToResponse(agent)),
        total: result.total,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch user agents: ${errorMessage}`);
    }
  }

  async updateAgentStatus(
    id: string,
    status: AgentStatus,
    userId: string
  ): Promise<AgentResponseDto> {
    try {
      let legacyMode = false;
      let existingAgent: any;
      try {
        existingAgent = await this.agentRepository.findById(id, userId);
      } catch (dbError: unknown) {
        if (!isLegacyAgentSchemaError(dbError)) {
          throw dbError;
        }
        legacyMode = true;
        existingAgent = await queryLegacyAgentById(this.db.client, id, userId);
      }
      if (!existingAgent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      let agent: any;
      if (legacyMode) {
        agent = await updateLegacyAgent(this.db.client, id, userId, { status: status as string });
      } else {
        try {
          agent = await this.agentRepository.updateStatus(id, status as any);
        } catch (dbError: unknown) {
          if (!isLegacyAgentSchemaError(dbError)) {
            throw dbError;
          }
          agent = await updateLegacyAgent(this.db.client, id, userId, { status: status as string });
        }
      }
      if (!agent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }
      return this.mapAgentToResponse(agent);
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to update agent status: ${errorMessage}`);
    }
  }

  async getActiveAgents(userId: string): Promise<AgentResponseDto[]> {
    const agents = await this.withLegacyFallback(
      () => this.agentRepository.findActive(userId),
      () => queryLegacyAgentsActive(this.db.client, userId)
    );
    const enriched = await this.attachMetadata(agents);
    return enriched.map((agent: any) => this.mapAgentToResponse(agent));
  }

  async getAgentStats(id: string, userId: string): Promise<any> {
    try {
      const agent = await this.withLegacyFallback(
        () => this.agentRepository.findById(id, userId),
        () => queryLegacyAgentById(this.db.client, id, userId)
      );
      if (!agent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      // Return basic stats derived from the agent
      return {
        id: agent.id,
        name: agent.name,
        type: agent.type,
        status: agent.status,
        capabilities: agent.capabilities || [],
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      };
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agent stats: ${errorMessage}`);
    }
  }

  async getAgentTypeCounts(_userId: string): Promise<Record<string, number>> {
    try {
      const statusCounts = await this.withLegacyFallback(
        () => this.agentRepository.countByStatus(),
        () => queryLegacyStatusCounts(this.db.client)
      );
      return statusCounts.reduce((acc: Record<string, number>, item: any) => {
        acc[item.status] = item.count;
        return acc;
      }, {});
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agent type counts: ${errorMessage}`);
    }
  }

  /**
   * Progressive disclosure: returns categories with sample agents.
   * Public method that doesn't require user authentication.
   */
  async getAgentDirectory(
    category?: string,
    limit: number = 10
  ): Promise<{
    categories: Array<{ name: string; count: number; agents: any[] }>;
    total: number;
    tier: number;
  }> {
    try {
      const allAgents = await this.withLegacyFallback(
        () => (this.agentRepository as any).findAll(),
        () => queryLegacyAgentsSystemAll(this.db.client)
      );
      const filtered = category
        ? allAgents.filter((a: any) => {
            const profile = (a.profile || {}) as any;
            return profile.category === category || a.metadata?.category === category;
          })
        : allAgents;

      const categoryMap = new Map<string, any[]>();
      for (const agent of filtered) {
        const profile = (agent.profile || {}) as any;
        const agentCategory = profile.category || agent.metadata?.category || 'Uncategorized';
        if (!categoryMap.has(agentCategory)) {
          categoryMap.set(agentCategory, []);
        }
        categoryMap.get(agentCategory)!.push(agent);
      }

      const categories = Array.from(categoryMap.entries()).map(([name, agents]) => ({
        name,
        count: agents.length,
        agents: agents.slice(0, limit).map((a: any) => this.mapAgentToResponse(a)),
      }));

      return {
        categories,
        total: filtered.length,
        tier: 1,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agent directory: ${errorMessage}`);
    }
  }

  /**
   * Public method to list available agent categories with counts.
   */
  async getAgentCategories(): Promise<{
    categories: Array<{ name: string; count: number }>;
    total: number;
  }> {
    try {
      const allAgents = await this.withLegacyFallback(
        () => (this.agentRepository as any).findAll(),
        () => queryLegacyAgentsSystemAll(this.db.client)
      );
      const categoryCounts = new Map<string, number>();

      for (const agent of allAgents) {
        const profile = (agent.profile || {}) as any;
        const category = profile.category || agent.metadata?.category || 'Uncategorized';
        categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
      }

      const categories = Array.from(categoryCounts.entries()).map(([name, count]) => ({
        name,
        count,
      }));

      return {
        categories,
        total: allAgents.length,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to fetch agent categories: ${errorMessage}`);
    }
  }

  /**
   * Filter agents by semantic chain properties.
   */
  async getAgentsWithFilters(
    userId: string,
    filters: {
      category?: string;
      domain?: string;
      visibility?: string;
      dacc_role?: string;
    },
    limit: number = 50,
    offset: number = 0
  ): Promise<{ data: AgentResponseDto[]; total: number }> {
    try {
      const allAgents = await this.withLegacyFallback(
        () => (this.agentRepository as any).findByUserId(userId),
        () => queryLegacyAgentsAll(this.db.client, userId, 200)
      );
      const filtered = allAgents.filter((agent: any) => {
        const profile = (agent.profile || {}) as any;
        if (filters.category && profile.category !== filters.category) return false;
        if (filters.domain && profile.domain !== filters.domain) return false;
        if (filters.visibility && profile.visibility !== filters.visibility) return false;
        if (filters.dacc_role && profile.dacc_role !== filters.dacc_role) return false;
        return true;
      });

      const paginated = filtered.slice(offset, offset + limit);
      const enriched = await this.attachMetadata(paginated);

      return {
        data: enriched.map((agent: any) => this.mapAgentToResponse(agent)),
        total: filtered.length,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to filter agents: ${errorMessage}`);
    }
  }

  async activateAgent(id: string, userId: string): Promise<AgentResponseDto> {
    return this.updateAgentStatus(id, AgentStatus.ACTIVE, userId);
  }

  async deactivateAgent(id: string, userId: string): Promise<AgentResponseDto> {
    return this.updateAgentStatus(id, AgentStatus.INACTIVE, userId);
  }

  async pauseAgent(id: string, userId: string): Promise<AgentResponseDto> {
    return this.updateAgentStatus(id, AgentStatus.IDLE, userId);
  }

  async markAgentBusy(id: string, userId: string): Promise<AgentResponseDto> {
    return this.updateAgentStatus(id, AgentStatus.BUSY, userId);
  }

  async markAgentError(id: string, userId: string): Promise<AgentResponseDto> {
    return this.updateAgentStatus(id, AgentStatus.ERROR, userId);
  }

  async deployAgent(
    id: string,
    userId: string,
    target: 'cloud' | 'local' | 'hybrid' = 'cloud'
  ): Promise<{
    agent: AgentResponseDto;
    deployment: {
      status: 'deployed';
      target: 'cloud' | 'local' | 'hybrid';
      orchestrator: 'kubernetes' | 'docker' | 'hybrid';
      deployedAt: string;
    };
  }> {
    const agent = await this.activateAgent(id, userId);
    const orchestrator =
      target === 'local' ? 'docker' : target === 'hybrid' ? 'hybrid' : 'kubernetes';

    return {
      agent,
      deployment: {
        status: 'deployed',
        target,
        orchestrator,
        deployedAt: new Date().toISOString(),
      },
    };
  }

  async searchAgents(
    userId: string,
    query: string,
    _page: number = 1,
    _limit: number = 50
  ): Promise<{ data: AgentResponseDto[]; total: number }> {
    try {
      const agents = await this.withLegacyFallback(
        () => this.agentRepository.search(query, userId),
        () => searchLegacyAgents(this.db.client, userId, query, _limit)
      );
      const enriched = await this.attachMetadata(agents);

      return {
        data: enriched.map((agent: any) => this.mapAgentToResponse(agent)),
        total: enriched.length,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to search agents: ${errorMessage}`);
    }
  }

  /**
   * Update agent profile (self-identification)
   * Allows agents to update their own profile information
   */
  async updateAgentProfile(id: string, profileDto: any, userId: string): Promise<AgentResponseDto> {
    try {
      const existingAgent = await this.agentRepository.findById(id, userId);
      if (!existingAgent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }

      // Merge existing profile with new profile data
      const currentProfile = (existingAgent as any).profile || {};
      const newProfile = {
        ...currentProfile,
        ...profileDto,
        lastUpdated: new Date().toISOString(),
      };

      const agent = await this.agentRepository.update(id, userId, {
        profile: newProfile,
      });

      if (!agent) {
        throw new NotFoundException(`Agent with ID ${id} not found`);
      }
      return this.mapAgentToResponse(agent);
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to update agent profile: ${errorMessage}`);
    }
  }

  private mapAgentToResponse(agent: any): AgentResponseDto {
    const metadata = this.extractMetadataValue(agent?.metadata);
    return {
      ...agent,
      type: agent.type as AgentType,
      status: agent.status as AgentStatus,
      capabilities: agent.capabilities
        ? agent.capabilities.map((cap: any) => cap as AgentCapability)
        : [],
      lastActive: agent.lastActiveAt || new Date(),
      metadata,
    } as AgentResponseDto;
  }

  private normalizeMetadataInput(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  }

  private extractMetadataValue(value: any): Record<string, unknown> | undefined {
    if (!value) return undefined;
    if (typeof value === 'object' && 'metadata' in value) {
      const candidate = (value as { metadata?: unknown }).metadata;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        return candidate as Record<string, unknown>;
      }
    }
    if (typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return undefined;
  }

  private async attachMetadata(agents: any[]): Promise<any[]> {
    if (!agents.length) return agents;
    const agentIds = agents.map((agent) => agent.id).filter(Boolean);
    if (!agentIds.length) return agents;
    const metadataRows = await this.withLegacyFallback(
      () => this.agentRepository.findMetadataByAgentIds(agentIds),
      async () => []
    );
    const metadataById = new Map(metadataRows.map((row: any) => [row.agentId, row.metadata]));

    return agents.map((agent) => {
      const existing = this.extractMetadataValue(agent?.metadata);
      const metadata = existing ?? metadataById.get(agent.id);
      return {
        ...agent,
        metadata,
      };
    });
  }
}
