import cytoscape from 'cytoscape';

export interface ReasoningHopStep {
  fromEntityId: string;
  toEntityId: string;
  edgeId?: string;
  claimPredicate: string;
  description?: string;
}

export class GraphCameraController {
  private cy: cytoscape.Core | null = null;
  private animationTimer: number | null = null;
  private isPlaying = false;
  private prefersReducedMotion = false;

  constructor(cyInstance?: cytoscape.Core | null) {
    if (cyInstance) {
      this.attach(cyInstance);
    }
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  }

  public attach(cyInstance: cytoscape.Core): void {
    this.cy = cyInstance;
  }

  public detach(): void {
    this.stopAnimation();
    this.cy = null;
  }

  private getDuration(standardMs: number): number {
    return this.prefersReducedMotion ? 0 : standardMs;
  }

  public fitGraph(padding = 40): void {
    if (!this.cy) return;
    this.stopAnimation();
    this.cy.animate({
      fit: {
        eles: this.cy.elements(':visible'),
        padding,
      },
      duration: this.getDuration(400),
      easing: 'ease-in-out-cubic',
    });
  }

  public resetCamera(): void {
    this.fitGraph(50);
  }

  public zoomIn(): void {
    if (!this.cy) return;
    this.stopAnimation();
    const currentZoom = this.cy.zoom();
    const center = { x: this.cy.width() / 2, y: this.cy.height() / 2 };
    this.cy.animate({
      zoom: {
        level: Math.min(currentZoom * 1.3, 3.5),
        renderedPosition: center,
      },
      duration: this.getDuration(200),
    });
  }

  public zoomOut(): void {
    if (!this.cy) return;
    this.stopAnimation();
    const currentZoom = this.cy.zoom();
    const center = { x: this.cy.width() / 2, y: this.cy.height() / 2 };
    this.cy.animate({
      zoom: {
        level: Math.max(currentZoom * 0.75, 0.25),
        renderedPosition: center,
      },
      duration: this.getDuration(200),
    });
  }

  public focusEntity(entityId: string, zoomLevel = 1.4, duration = 400): void {
    if (!this.cy) return;
    this.stopAnimation();
    const node = this.cy.getElementById(entityId);
    if (!node || node.length === 0) return;

    this.cy.animate({
      center: { eles: node },
      zoom: Math.min(Math.max(zoomLevel, 1.0), 2.2),
      duration: this.getDuration(duration),
      easing: 'ease-in-out-cubic',
    });
  }

  public focusNeighbourhood(entityId: string, duration = 450): void {
    if (!this.cy) return;
    this.stopAnimation();
    const node = this.cy.getElementById(entityId);
    if (!node || node.length === 0) return;

    const neighborhood = node.closedNeighborhood();
    this.cy.animate({
      fit: {
        eles: neighborhood,
        padding: 60,
      },
      duration: this.getDuration(duration),
      easing: 'ease-in-out-cubic',
    });
  }

  public focusRelationship(edgeId: string, duration = 450): void {
    if (!this.cy) return;
    this.stopAnimation();
    const edge = this.cy.getElementById(edgeId);
    if (!edge || edge.length === 0) return;

    const endpoints = edge.connectedNodes();
    this.cy.animate({
      fit: {
        eles: endpoints.union(edge),
        padding: 70,
      },
      duration: this.getDuration(duration),
      easing: 'ease-in-out-cubic',
    });
  }

  public focusReasoningPath(nodeIds: string[], edgeIds: string[], duration = 600): void {
    if (!this.cy) return;
    this.stopAnimation();
    const pathNodes = this.cy.nodes().filter((n) => nodeIds.includes(n.id()));
    const pathEdges = this.cy.edges().filter((e) => edgeIds.includes(e.id()));
    const pathElements = pathNodes.union(pathEdges);

    if (pathElements.length === 0) {
      this.fitGraph(50);
      return;
    }

    this.cy.animate({
      fit: {
        eles: pathElements,
        padding: 80,
      },
      duration: this.getDuration(duration),
      easing: 'ease-in-out-cubic',
    });
  }

  public playReasoningSequence(
    steps: ReasoningHopStep[],
    onStepChange: (stepIndex: number) => void,
    onComplete?: () => void
  ): void {
    if (!this.cy || steps.length === 0) return;
    this.stopAnimation();
    this.isPlaying = true;

    let currentStep = 0;

    const executeHop = () => {
      if (!this.isPlaying || !this.cy) return;

      if (currentStep >= steps.length) {
        // Final frame: frame full path
        const allNodeIds = Array.from(
          new Set(steps.flatMap((s) => [s.fromEntityId, s.toEntityId]))
        );
        const allEdgeIds = steps.map((s) => s.edgeId).filter(Boolean) as string[];
        this.focusReasoningPath(allNodeIds, allEdgeIds, 800);
        this.isPlaying = false;
        if (onComplete) onComplete();
        return;
      }

      onStepChange(currentStep);
      const hop = steps[currentStep];

      // Focus transition from source towards target entity
      const fromNode = this.cy.getElementById(hop.fromEntityId);
      const toNode = this.cy.getElementById(hop.toEntityId);
      const edge = hop.edgeId ? this.cy.getElementById(hop.edgeId) : null;

      const elementsToFrame = [fromNode, toNode, edge].filter(Boolean) as cytoscape.Collection[];
      let unionEles = this.cy.collection();
      elementsToFrame.forEach((el) => {
        unionEles = unionEles.union(el);
      });

      this.cy.animate({
        fit: {
          eles: unionEles,
          padding: 70,
        },
        duration: this.getDuration(700),
        easing: 'ease-in-out-cubic',
      });

      currentStep++;
      // Pause at each hop for evidence absorption
      this.animationTimer = window.setTimeout(executeHop, this.getDuration(2200));
    };

    executeHop();
  }

  public stopAnimation(): void {
    if (this.animationTimer !== null) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
    this.isPlaying = false;
  }

  public isAnimating(): boolean {
    return this.isPlaying;
  }
}
