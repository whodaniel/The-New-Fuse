"use strict";
/**
 * FeatureTrackingService (compiled-style JS sibling of FeatureTrackingService.ts)
 *
 * Kept in step with the .ts source, following the repo convention of carrying
 * the compiled artifact beside the source (cf. scripts/populate-feature-tracker.js).
 * See the .ts file for the full documentation, including the honest storage
 * note: there is no `features` table in the drizzle schema yet, so records
 * live in an in-memory registry, as the original FeatureTracker class did.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FeatureTrackingService = exports.FeatureStage = void 0;
var FeatureStage;
(function (FeatureStage) {
    FeatureStage["ANALYSIS"] = "ANALYSIS";
    FeatureStage["DESIGN"] = "DESIGN";
    FeatureStage["DEVELOPMENT"] = "DEVELOPMENT";
    FeatureStage["TESTING"] = "TESTING";
    FeatureStage["REVIEW"] = "REVIEW";
    FeatureStage["DEPLOYMENT"] = "DEPLOYMENT";
    FeatureStage["COMPLETED"] = "COMPLETED";
})(FeatureStage || (exports.FeatureStage = FeatureStage = {}));
class FeatureTrackingService {
    constructor(client) {
        this.client = client;
        this.features = new Map();
        this.counter = 0;
    }
    async createFeature(name, description, dependencies = []) {
        this.counter += 1;
        const featureId = `feature_${this.counter}_${name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')}`;
        const now = new Date();
        const feature = {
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
    async getFeature(featureId) {
        const feature = this.features.get(featureId);
        if (!feature) {
            throw new Error(`Feature ${featureId} not found`);
        }
        return feature;
    }
    async listFeatures() {
        return [...this.features.values()];
    }
    async updateStage(featureId, newStage, previousStage) {
        const feature = await this.getFeature(featureId);
        if (previousStage !== undefined && previousStage !== feature.currentStage) {
            throw new Error(`Stage mismatch for feature ${featureId}: expected previous stage ${feature.currentStage}, got ${previousStage}`);
        }
        const now = new Date();
        const transition = {
            from: feature.currentStage,
            to: newStage,
            timestamp: now,
            duration: now.getTime() - feature.lastUpdated.getTime(),
        };
        const updated = {
            ...feature,
            currentStage: newStage,
            stageHistory: [...feature.stageHistory, transition],
            lastUpdated: now,
            completionPercentage: this.calculateCompletionPercentage(newStage),
        };
        this.features.set(featureId, updated);
        return updated;
    }
    async updateMetrics(featureId, metrics) {
        const feature = await this.getFeature(featureId);
        const updated = {
            ...feature,
            metrics: { ...feature.metrics, ...metrics },
            lastUpdated: new Date(),
        };
        this.features.set(featureId, updated);
        return updated;
    }
    async updateQualitativeAssessment(featureId, assessment) {
        const feature = await this.getFeature(featureId);
        const now = new Date();
        const updated = {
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
    calculateCompletionPercentage(stage) {
        const stages = Object.values(FeatureStage);
        const currentIndex = stages.indexOf(stage);
        return Math.round((currentIndex / (stages.length - 1)) * 100);
    }
}
exports.FeatureTrackingService = FeatureTrackingService;
exports.default = FeatureTrackingService;
