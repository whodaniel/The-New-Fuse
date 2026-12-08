/**
 * SessionHonestAssessment.js
 *
 * Honest record of the tasks attempted in the session that produced the
 * self-learning system, in the exact shape consumed by
 * scripts/test-self-learning-system.js:
 *
 *   SessionHonestAssessment.sessionId      -> string
 *   SessionHonestAssessment.tasksAttempted -> Array<{
 *     taskType: string,
 *     description: string,
 *     method: string,
 *     success: boolean,
 *     successScore: number (0..1),
 *     notes: string
 *   }>
 *
 * Scores are deliberately not flattering: failed and partial attempts are
 * recorded as such, because the learning system is only useful if the data
 * fed into it is honest.
 */

export const SessionHonestAssessment = {
  sessionId: 'session_self_learning_demo_001',

  tasksAttempted: [
    {
      taskType: 'browser_agent_communication',
      description: 'Communicate with a browser-based agent via snapshot and element interaction',
      method: 'browser_automation',
      success: false,
      successScore: 0.2,
      notes: 'Initial failure - connection timeout before the page snapshot returned'
    },
    {
      taskType: 'browser_agent_communication',
      description: 'Retry browser agent communication with a longer timeout and explicit retries',
      method: 'browser_automation',
      success: true,
      successScore: 0.7,
      notes: 'Interaction worked once timeout and retry handling were added'
    },
    {
      taskType: 'template_system_design',
      description: 'Design a reusable handoff template system to eliminate coherence drift',
      method: 'template_generation',
      success: true,
      successScore: 0.9,
      notes: 'Template structure validated against prior manual handoffs'
    },
    {
      taskType: 'vs_code_agent_discovery',
      description: 'Discover which agents are reachable from the VS Code environment',
      method: 'direct_execution',
      success: true,
      successScore: 0.8,
      notes: 'Agents enumerated from workspace configuration; one stale entry found'
    },
    {
      taskType: 'coherence_drift_analysis',
      description: 'Measure how much context is lost between manual agent handoffs',
      method: 'direct_execution',
      success: false,
      successScore: 0.4,
      notes: 'Analysis incomplete - handoff documents were inconsistent in structure'
    },
    {
      taskType: 'coherence_drift_analysis',
      description: 'Re-run drift analysis against template-generated handoffs',
      method: 'template_generation',
      success: true,
      successScore: 0.85,
      notes: 'Structured templates made drift measurable and much smaller'
    }
  ]
};

