/**
 * FeatureTrackingService
 *
 * Persistence-facing service for the feature tracker, used by
 * scripts/populate-feature-tracker.ts (and its compiled .js sibling).
 *
 * The domain types (FeatureStage, CodeMetrics, QualitativeAssessment,
 * FeatureProgress) are the canonical ones from the feature-tracker package
 * (@the-new-fuse/feature-tracker, now archived under
 * archive/skill-consolidation-20260829/feature-tracker/src/types.ts); they
 * are reproduced here so this service has no dependency on a package that
 * is no longer part of the workspace.
 *
 * Storage note (honest): packages/database has no `features` table in its
 * drizzle schema today, so records are kept in an in-memory registry keyed
 * by featureId - the same model the original FeatureTracker class used.
 * The constructor accepts the drizzle client so call sites keep their
 * shape and a future schema migration can persist through it without
 * changing the API.
 */

export enum FeatureStage {
  ANALYSIS = 'ANALYSIS',
  DESIGN = 'DESIGN',
  DEVELOPMENT = 'DEVELOPMENT',
  TESTING = 'TESTING',
  REVIEW = 'REVIEW',
  DEPLOYMENT = 'DEPLOYMENT',
  COMPLETED = 'COMPLETED',
}

export interface CodeMetrics {
  linesOfCode: number;
  filesModified: string[];
  newFiles: string[];
  tokensUsed: number;
  testCoverage?: number;
}

export interface QualitativeAssessment {
  challenges: string[];
  risks: string[];
  notes: string;
  lastUpdated: Date;
}

export interface StageTransition {
  from: FeatureStage;
  to: FeatureStage;
  timestamp: Date;
  duration: number; // milliseconds in previous stage
}

export interface FeatureProgress {
  featureId: string;
  name: string;
  description: string;
  currentStage: FeatureStage;
  metrics: CodeMetrics;
  qualitativeAssessment: QualitativeAssessment;
  stageHistory: StageTransition[];
  dependencies: string[]; // IDs of features this feature depends on
  startTime: Date;
  lastUpdated: Date;
  estimatedCompletion?: Date;
  completionPercentage: number;
}

export class FeatureTrackingService {
  private features: Map<string, FeatureProgress> = new Map();
  private counter = 0;

  /**
   * @param client the repo's drizzle client (see @the-new-fuse/database).
   *   Stored for future persistence; see the storage note above.
   */
  constructor(private readonly client?: unknown) {}

  async createFeature(
    name: string,
    description: string,
    dependencies: string[] = []
  ): Promise<FeatureProgress> {
    this.counter += 1;
    const featureId = `feature_${this.counter}_${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')}`;
    const now = new Date();
    const feature: FeatureProgress = {
      featureId,
      name,
      description,
      currentStage: FeatureStage.ANALYSIS,
      metrics: {
        linesOfCode: 0,
        filesModified: [],
        newFiles: [],
        tokensUsed: 0,
        testCoverage: 0,
      },
      qualitativeAssessment: {
        challenges: [],
        risks: [],
        notes: '',
        lastUpdated: now,
      },
      stageHistory: [],
      dependencies,
      startTime: now,
      lastUpdated: now,
      completionPercentage: this.calculateCompletionPercentage(FeatureStage.ANALYSIS),
    };
    this.features.set(featureId, feature);
    return feature;
  }

  async getFeature(featureId: string): Promise<FeatureProgress> {
    const feature = this.features.get(featureId);
    if (!feature) {
      throw new Error(`Feature ${featureId} not found`);
    }
    return feature;
  }

  async listFeatures(): Promise<FeatureProgress[]> {
    return [...this.features.values()];
  }

  async updateStage(
    featureId: string,
    newStage: FeatureStage,
    previousStage?: FeatureStage
  ): Promise<FeatureProgress> {
    const feature = await this.getFeature(featureId);
    if (previousStage !== undefined && previousStage !== feature.currentStage) {
      throw new Error(
        `Stage mismatch for feature ${featureId}: expected previous stage ${feature.currentStage}, got ${previousStage}`
      );
    }
    const now = new Date();
    const transition: StageTransition = {
      from: feature.currentStage,
      to: newStage,
      timestamp: now,
      duration: now.getTime() - feature.lastUpdated.getTime(),
    };
    const updated: FeatureProgress = {
      ...feature,
      currentStage: newStage,
      stageHistory: [...feature.stageHistory, transition],
      lastUpdated: now,
      completionPercentage: this.calculateCompletionPercentage(newStage),
    };
    this.features.set(featureId, updated);
    return updated;
  }

  async updateMetrics(
    featureId: string,
    metrics: Partial<CodeMetrics>
  ): Promise<FeatureProgress> {
    const feature = await this.getFeature(featureId);
    const updated: FeatureProgress = {
      ...feature,
      metrics: { ...feature.metrics, ...metrics },
      lastUpdated: new Date(),
    };
    this.features.set(featureId, updated);
    return updated;
  }

  async updateQualitativeAssessment(
    featureId: string,
    assessment: Partial<QualitativeAssessment>
  ): Promise<FeatureProgress> {
    const feature = await this.getFeature(featureId);
    const now = new Date();
    const updated: FeatureProgress = {
      ...feature,
      qualitativeAssessment: {
        ...feature.qualitativeAssessment,
        ...assessment,
        lastUpdated: now,
      },
      lastUpdated: now,
    };
    this.features.set(featureId, updated);
    return updated;
  }

  private calculateCompletionPercentage(stage: FeatureStage): number {
    const stages = Object.values(FeatureStage);
    const currentIndex = stages.indexOf(stage);
    return Math.round((currentIndex / (stages.length - 1)) * 100);
  }
}

export default FeatureTrackingService;
