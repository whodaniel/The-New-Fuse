/**
 * SelfLearningTaskSystem.js
 *
 * A dependency-free JavaScript implementation of the self-learning task
 * system exercised by scripts/test-self-learning-system.js.
 *
 * The system records task attempts, tracks per-method performance, adapts
 * simple neural-network-style weights from observed outcomes, and produces
 * method recommendations, analytics, and a full export of its learning
 * state. No external ML packages are required.
 */

class SelfLearningTaskSystem {
  constructor() {
    /** @type {Array<object>} every attempt ever started, in order */
    this.attempts = [];
    /** @type {Map<string, {method: string, attempts: number, successes: number, totalScore: number, weight: number}>} */
    this.methods = new Map();
    this.attemptCounter = 0;
    // A deliberately small "neural network": one node per known method and
    // one per known task type, with weights nudged by observed outcomes.
    this.neuralNetworkState = {
      nodeCount: 0,
      weights: {},
      learningRate: 0.1,
      epochs: 0
    };
  }

  _ensureMethod(method) {
    if (!this.methods.has(method)) {
      this.methods.set(method, {
        method,
        attempts: 0,
        successes: 0,
        totalScore: 0,
        weight: 0.5
      });
      this._syncNodeCount();
    }
    return this.methods.get(method);
  }

  _syncNodeCount() {
    const taskTypes = new Set(this.attempts.map((a) => a.taskType));
    this.neuralNetworkState.nodeCount = this.methods.size + taskTypes.size;
  }

  /**
   * Begin a task attempt. Returns the attempt id used to complete it.
   */
  startTaskAttempt({ sessionId, agentRole, taskType, taskDescription, method, parameters = {}, context = {} }) {
    this.attemptCounter += 1;
    const attemptId = `attempt_${this.attemptCounter}`;
    this._ensureMethod(method);
    const attempt = {
      attemptId,
      sessionId,
      agentRole,
      taskType,
      taskDescription,
      method,
      parameters,
      context,
      startedAt: new Date().toISOString(),
      completed: false,
      result: null
    };
    this.attempts.push(attempt);
    this._syncNodeCount();
    return attemptId;
  }

  /**
   * Complete a previously started attempt and learn from its outcome.
   */
  completeTaskAttempt(attemptId, { success, successScore, failureReason, errorCount = 0, retryCount = 0 }) {
    const attempt = this.attempts.find((a) => a.attemptId === attemptId);
    if (!attempt) {
      throw new Error(`Unknown attempt id: ${attemptId}`);
    }
    attempt.completed = true;
    attempt.completedAt = new Date().toISOString();
    attempt.result = { success, successScore, failureReason, errorCount, retryCount };

    const record = this._ensureMethod(attempt.method);
    record.attempts += 1;
    if (success) record.successes += 1;
    record.totalScore += successScore;

    // Weight update: move the method's weight toward the observed score.
    const key = `${attempt.taskType}::${attempt.method}`;
    const previous = this.neuralNetworkState.weights[key] ?? record.weight;
    const updated =
      previous + this.neuralNetworkState.learningRate * (successScore - previous);
    this.neuralNetworkState.weights[key] = Math.min(1, Math.max(0, updated));
    record.weight = this.neuralNetworkState.weights[key];
    this.neuralNetworkState.epochs += 1;

    return attempt;
  }

  _methodStatsFor(taskType) {
    const stats = new Map();
    for (const attempt of this.attempts) {
      if (!attempt.completed || !attempt.result) continue;
      if (taskType && attempt.taskType !== taskType) continue;
      const entry = stats.get(attempt.method) || { attempts: 0, totalScore: 0 };
      entry.attempts += 1;
      entry.totalScore += attempt.result.successScore;
      stats.set(attempt.method, entry);
    }
    return stats;
  }

  /**
   * Recommend a method for a task type based on everything learned so far.
   */
  getMethodRecommendation({ taskType, context = {} }) {
    const perTask = this._methodStatsFor(taskType);
    const candidates = [];

    if (perTask.size > 0) {
      for (const [method, s] of perTask) {
        candidates.push({ method, confidence: s.totalScore / s.attempts, uses: s.attempts });
      }
    } else {
      // No direct experience with this task type: fall back to the global
      // performance of every known method, discounted for uncertainty.
      for (const record of this.methods.values()) {
        if (record.attempts === 0) continue;
        candidates.push({
          method: record.method,
          confidence: (record.totalScore / record.attempts) * 0.5,
          uses: record.attempts
        });
      }
    }

    candidates.sort((a, b) => b.confidence - a.confidence);

    if (candidates.length === 0) {
      return {
        recommendedMethod: 'direct_execution',
        confidence: 0.1,
        reasoning:
          'No attempts recorded yet; defaulting to direct execution until the system has data to learn from.',
        alternatives: []
      };
    }

    const [best, ...rest] = candidates;
    const reasoning =
      perTask.size > 0
        ? `"${best.method}" has the best observed average score (${(best.confidence * 100).toFixed(1)}%) across ${best.uses} attempt(s) of task type "${taskType}".`
        : `No attempts recorded for task type "${taskType}" yet; recommending "${best.method}" from global method performance, discounted for uncertainty.`;

    return {
      recommendedMethod: best.method,
      confidence: best.confidence,
      reasoning,
      alternatives: rest.map((c) => ({ method: c.method, confidence: c.confidence }))
    };
  }

  /**
   * Aggregate analytics over all completed attempts.
   */
  getAnalytics() {
    const completed = this.attempts.filter((a) => a.completed && a.result);
    const totalAttempts = completed.length;
    const successes = completed.filter((a) => a.result.success).length;
    const overallSuccessRate = totalAttempts === 0 ? 0 : successes / totalAttempts;

    const topMethods = [...this.methods.values()]
      .filter((m) => m.attempts > 0)
      .map((m) => ({
        method: m.method,
        successRate: m.totalScore / m.attempts,
        usage: m.attempts
      }))
      .sort((a, b) => b.successRate - a.successRate);

    // Trend per task type: compare the second half of attempts with the first.
    const byType = new Map();
    for (const attempt of completed) {
      if (!byType.has(attempt.taskType)) byType.set(attempt.taskType, []);
      byType.get(attempt.taskType).push(attempt.result.successScore);
    }
    const improvementTrends = [...byType.entries()].map(([taskType, scores]) => {
      let trend = 'insufficient data';
      if (scores.length >= 2) {
        const mid = Math.floor(scores.length / 2);
        const firstAvg = scores.slice(0, mid).reduce((s, v) => s + v, 0) / Math.max(1, mid);
        const secondAvg =
          scores.slice(mid).reduce((s, v) => s + v, 0) / Math.max(1, scores.length - mid);
        if (secondAvg > firstAvg + 0.05) trend = 'improving';
        else if (secondAvg < firstAvg - 0.05) trend = 'declining';
        else trend = 'stable';
      }
      return { taskType, trend };
    });

    const recommendations = [];
    if (topMethods.length > 0) {
      recommendations.push(
        `Prefer "${topMethods[0].method}" where applicable - highest observed average score (${(topMethods[0].successRate * 100).toFixed(1)}%).`
      );
    }
    const weakest = topMethods[topMethods.length - 1];
    if (weakest && topMethods.length > 1 && weakest.successRate < 0.5) {
      recommendations.push(
        `Review "${weakest.method}" - observed average score is only ${(weakest.successRate * 100).toFixed(1)}%; add retries, longer timeouts, or switch methods.`
      );
    }
    for (const t of improvementTrends) {
      if (t.trend === 'declining') {
        recommendations.push(`Task type "${t.taskType}" is declining - investigate before it degrades further.`);
      }
    }
    if (recommendations.length === 0) {
      recommendations.push('Keep recording attempts; recommendations sharpen as more outcomes are observed.');
    }

    return { totalAttempts, overallSuccessRate, topMethods, improvementTrends, recommendations };
  }

  /**
   * Export the full learning state for external analysis.
   */
  exportLearningData() {
    return {
      exportedAt: new Date().toISOString(),
      attempts: this.attempts,
      methods: [...this.methods.values()].map((m) => ({
        method: m.method,
        attempts: m.attempts,
        successes: m.successes,
        averageScore: m.attempts === 0 ? 0 : m.totalScore / m.attempts,
        weight: m.weight
      })),
      neuralNetworkState: {
        nodeCount: this.neuralNetworkState.nodeCount,
        weights: this.neuralNetworkState.weights,
        learningRate: this.neuralNetworkState.learningRate,
        epochs: this.neuralNetworkState.epochs
      },
      analytics: this.getAnalytics()
    };
  }
}

export { SelfLearningTaskSystem };
