import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import './demo.css';
import { DEMO_CHAPTERS, DEMO_EDGES } from './demoData';
import { PersistentStage, StageRefs } from './PersistentStage';
import { PresentationControls } from './PresentationControls';
import { useNoesisLiveDemo } from './useNoesisLiveDemo';

gsap.registerPlugin(ScrollTrigger);

export interface InsideNoesisProps {
  onNavigateToInvestigation?: () => void;
  onNavigateToAtlas?: () => void;
}

const CHAPTER_TARGET_OFFSETS: Record<string, number> = {
  opening: 0.0,
  sources: 0.148,
  extraction: 0.238,
  knowledge: 0.355,
  reasoning: 0.445,
  evidence: 0.565,
  conflicts: 0.665,
  stress: 0.765,
  reuse: 0.855,
  explore: 0.925,
  closing: 0.985,
};

export const InsideNoesis: React.FC<InsideNoesisProps> = ({
  onNavigateToInvestigation,
  onNavigateToAtlas,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const scrollTrackRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const scrollTriggerRef = useRef<ScrollTrigger | null>(null);
  const masterTlRef = useRef<gsap.core.Timeline | null>(null);

  // Stage element refs driven directly by GSAP without React re-renders per frame
  const openingLayer = useRef<HTMLDivElement>(null);
  const openingHeadline = useRef<HTMLDivElement>(null);
  const openingScrollCue = useRef<HTMLDivElement>(null);
  const docCards = useRef<Array<HTMLDivElement | null>>([]);
  const docHighlights = useRef<Array<HTMLSpanElement | null>>([]);
  const emergentChips = useRef<Array<HTMLDivElement | null>>([]);
  const ingestionLayer = useRef<HTMLDivElement>(null);
  const ingestionFiles = useRef<Array<HTMLDivElement | null>>([]);
  const ingestionStages = useRef<Array<HTMLDivElement | null>>([]);
  const ingestionSpans = useRef<Array<HTMLDivElement | null>>([]);
  const extractionLayer = useRef<HTMLDivElement>(null);
  const extractSentenceBox = useRef<HTMLDivElement>(null);
  const extractSubjectChip = useRef<HTMLDivElement>(null);
  const extractPredicateChip = useRef<HTMLDivElement>(null);
  const extractObjectChip = useRef<HTMLDivElement>(null);
  const extractQuoteCard = useRef<HTMLDivElement>(null);
  const graphLayer = useRef<HTMLDivElement>(null);
  const graphCameraGroup = useRef<SVGGElement>(null);
  const edgePaths = useRef<Record<string, SVGPathElement | null>>({});
  const edgeLabels = useRef<Record<string, SVGGElement | null>>({});
  const nodeGroups = useRef<Record<string, SVGGElement | null>>({});
  const reasoningQuestionBox = useRef<HTMLDivElement>(null);
  const reasoningHopCard = useRef<HTMLDivElement>(null);
  const reasoningConclusionPill = useRef<HTMLDivElement>(null);
  const evidenceLayer = useRef<HTMLDivElement>(null);
  const conflictLayer = useRef<HTMLDivElement>(null);
  const stressLayer = useRef<HTMLDivElement>(null);
  const amortizationLayer = useRef<HTMLDivElement>(null);
  const differentiationLayer = useRef<HTMLDivElement>(null);
  const closingLayer = useRef<HTMLDivElement>(null);

  const stageRefs = useRef<StageRefs>({
    openingLayer,
    openingHeadline,
    openingScrollCue,
    docCards,
    docHighlights,
    emergentChips,
    ingestionLayer,
    ingestionFiles,
    ingestionStages,
    ingestionSpans,
    extractionLayer,
    extractSentenceBox,
    extractSubjectChip,
    extractPredicateChip,
    extractObjectChip,
    extractQuoteCard,
    graphLayer,
    graphCameraGroup,
    edgePaths,
    edgeLabels,
    nodeGroups,
    reasoningQuestionBox,
    reasoningHopCard,
    reasoningConclusionPill,
    evidenceLayer,
    conflictLayer,
    stressLayer,
    amortizationLayer,
    differentiationLayer,
    closingLayer,
  });

  const [activeChapterIndex, setActiveChapterIndex] = useState<number>(0);
  const [activeHopIndex, setActiveHopIndex] = useState<number>(0);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800
  );
  const [isAutoplaying, setIsAutoplaying] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  });

  // Stress Lab state (Chapter 07, non-destructive)
  const [excludedDocs, setExcludedDocs] = useState<string[]>([]);

  const {
    telemetry: liveTelemetry,
    runLiveWalkthrough,
    switchToIllustrated,
    runLiveAblationExclude,
  } = useNoesisLiveDemo();

  const lastChapterRef = useRef<number>(0);
  const lastHopRef = useRef<number>(0);
  const lastProgressBucketRef = useRef<number>(-1);

  const handleToggleExcludedDoc = useCallback(
    (docId: string) => {
      setExcludedDocs((prev) => {
        const next = prev.includes(docId)
          ? prev.filter((id) => id !== docId)
          : [...prev, docId];
        if (liveTelemetry.mode === 'live') {
          void runLiveAblationExclude(next);
        }
        return next;
      });
    },
    [liveTelemetry.mode, runLiveAblationExclude]
  );

  const handleResetStressLab = useCallback(() => {
    setExcludedDocs([]);
  }, []);

  // Scoped Lenis smooth scrolling + Master GSAP Timeline + ScrollTrigger
  useEffect(() => {
    const scroller = scrollerRef.current;
    const track = scrollTrackRef.current;
    if (!scroller || !track) return;

    const refs = stageRefs.current;

    // Prepare SVG edge dash lengths for progressive drawing
    const edgeLengths: Record<string, number> = {};
    DEMO_EDGES.forEach((edge) => {
      const pathEl = refs.edgePaths.current[edge.id];
      if (pathEl) {
        const len = Math.max(120, Math.ceil(pathEl.getTotalLength()));
        edgeLengths[edge.id] = len;
        gsap.set(pathEl, {
          strokeDasharray: len,
          strokeDashoffset: edge.id === 'edge_founded' ? 0 : len,
        });
      }
    });

    // Camera state object interpolated smoothly by GSAP
    const camera = { fx: 520, fy: 315, z: 1.32 };
    const applyCamera = () => {
      const group = refs.graphCameraGroup.current;
      if (!group) return;
      const tx = 600 - camera.fx * camera.z;
      const ty = 380 - camera.fy * camera.z;
      group.setAttribute(
        'transform',
        `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${camera.z.toFixed(4)})`
      );
    };
    applyCamera();

    // Initialize Lenis strictly scoped to this page's scroller container
    let lenis: Lenis | null = null;
    if (!reducedMotion) {
      lenis = new Lenis({
        wrapper: scroller,
        content: track,
        smoothWheel: true,
        lerp: 0.085,
        wheelMultiplier: 0.92,
      });
      lenisRef.current = lenis;
      lenis.on('scroll', ScrollTrigger.update);
    } else {
      lenisRef.current = null;
    }

    const tickerFn = (time: number) => {
      lenis?.raf(time * 1000);
    };
    if (lenis) {
      gsap.ticker.add(tickerFn);
      gsap.ticker.lagSmoothing(0);
    }

    // Build normalized 0 -> 100 master timeline (1 unit = 1% scroll)
    const tl = gsap.timeline({ paused: true });
    masterTlRef.current = tl;

    // Reset initial layer states deterministically
    tl.set(refs.openingLayer.current, { opacity: 1, scale: 1 });
    tl.set(refs.openingHeadline.current, { opacity: 1, y: 0, filter: 'blur(0px)' });
    tl.set(refs.openingScrollCue.current, { opacity: 1, y: 0 });
    tl.set(refs.ingestionLayer.current, { opacity: 0, y: 24 });
    tl.set(refs.extractionLayer.current, { opacity: 0, scale: 0.95 });
    tl.set(refs.graphLayer.current, { opacity: 0 });
    tl.set(refs.reasoningQuestionBox.current, { opacity: 0, y: -16 });
    tl.set(refs.reasoningHopCard.current, { opacity: 0, y: 18 });
    tl.set(refs.reasoningConclusionPill.current, { opacity: 0, scale: 0.92 });
    tl.set(refs.evidenceLayer.current, { opacity: 0, y: 20 });
    tl.set(refs.conflictLayer.current, { opacity: 0, y: 20 });
    tl.set(refs.stressLayer.current, { opacity: 0, y: 20 });
    tl.set(refs.amortizationLayer.current, { opacity: 0, y: 24 });
    tl.set(refs.differentiationLayer.current, { opacity: 0, y: 24 });
    tl.set(refs.closingLayer.current, { opacity: 0, scale: 0.96 });

    // Only Mercer & QuantumBridge initially active inside graph for Ch 02->03 handoff
    ['ent_project_horizon', 'ent_atlas_reasoning_engine', 'ent_vertex_research', 'ent_nova_intelligence_platform'].forEach(
      (id) => {
        const g = refs.nodeGroups.current[id];
        if (g) tl.set(g, { opacity: 0, scale: 0.72, transformOrigin: 'center center' }, 0);
      }
    );
    ['edge_worked_on', 'edge_developed_atlas', 'edge_collaborated', 'edge_developed_nova'].forEach(
      (id) => {
        const lbl = refs.edgeLabels.current[id];
        const pathEl = refs.edgePaths.current[id];
        if (lbl) tl.set(lbl, { opacity: 0 }, 0);
        if (pathEl) tl.set(pathEl, { opacity: 0 }, 0);
      }
    );

    // -----------------------------------------------------------------------
    // 0 -> 9: OPENING SCENE (Documents approach, fragments highlight, headline blurs out)
    // -----------------------------------------------------------------------
    tl.to(
      refs.openingHeadline.current,
      { opacity: 0, y: -44, filter: 'blur(8px)', duration: 6.5, ease: 'power2.inOut' },
      1.5
    );
    tl.to(
      refs.openingScrollCue.current,
      { opacity: 0, y: 14, duration: 3, ease: 'power2.out' },
      0.5
    );
    refs.docCards.current.forEach((card, idx) => {
      if (!card) return;
      const depthShift = idx % 2 === 0 ? -38 : -22;
      tl.to(
        card,
        {
          y: depthShift,
          scale: 1.07 + idx * 0.02,
          opacity: 0.98,
          duration: 7,
          ease: 'power1.out',
        },
        0.5
      );
    });
    refs.docHighlights.current.forEach((hl) => {
      if (!hl) return;
      tl.to(
        hl,
        {
          backgroundColor: 'rgba(217, 119, 87, 0.24)',
          color: '#F0EEE6',
          duration: 4,
          ease: 'power1.inOut',
        },
        2.5
      );
    });
    refs.emergentChips.current.forEach((chip, idx) => {
      if (!chip) return;
      tl.to(
        chip,
        {
          opacity: 1,
          y: -8,
          duration: 3.5,
          ease: 'power2.out',
        },
        4 + idx * 0.5
      );
    });
    tl.to(
      refs.openingLayer.current,
      { opacity: 0, scale: 1.06, duration: 3, ease: 'power2.inOut' },
      7.5
    );

    // -----------------------------------------------------------------------
    // 9 -> 18: CHAPTER 01 — INGESTION (Upload -> Parse -> Extract)
    // -----------------------------------------------------------------------
    tl.to(refs.ingestionLayer.current, { opacity: 1, y: 0, duration: 2.8, ease: 'power2.out' }, 8.5);
    tl.fromTo(
      refs.ingestionFiles.current.filter(Boolean),
      { x: -36, opacity: 0 },
      { x: 0, opacity: 1, stagger: 0.7, duration: 2.8, ease: 'power2.out' },
      9.2
    );
    tl.fromTo(
      refs.ingestionStages.current.filter(Boolean),
      { scale: 0.9, opacity: 0.4, borderColor: '#343430' },
      { scale: 1, opacity: 1, borderColor: '#D97757', stagger: 0.9, duration: 2.8, ease: 'power2.out' },
      11
    );
    tl.fromTo(
      refs.ingestionSpans.current.filter(Boolean),
      { y: 10, opacity: 0 },
      { y: 0, opacity: 1, stagger: 0.35, duration: 1.6, ease: 'power2.out' },
      11.8
    );
    tl.to(refs.ingestionLayer.current, { opacity: 0, scale: 1.04, duration: 2.2, ease: 'power2.inOut' }, 16.6);

    // -----------------------------------------------------------------------
    // 18 -> 28: CHAPTER 02 — KNOWLEDGE EXTRACTION (Sentence -> S / P / O -> Graph)
    // -----------------------------------------------------------------------
    tl.to(refs.extractionLayer.current, { opacity: 1, scale: 1, duration: 2.2, ease: 'power2.out' }, 18.0);
    tl.fromTo(
      refs.extractSentenceBox.current,
      { y: 18, opacity: 0 },
      { y: 0, opacity: 1, duration: 2.0, ease: 'power2.out' },
      18.2
    );
    tl.fromTo(
      refs.extractSubjectChip.current,
      { x: 40, opacity: 0, scale: 0.9 },
      { x: 0, opacity: 1, scale: 1, duration: 2.2, ease: 'power3.out' },
      20.0
    );
    tl.fromTo(
      refs.extractPredicateChip.current,
      { scale: 0.75, opacity: 0 },
      { scale: 1, opacity: 1, duration: 2.0, ease: 'power3.out' },
      20.8
    );
    tl.fromTo(
      refs.extractObjectChip.current,
      { x: -40, opacity: 0, scale: 0.9 },
      { x: 0, opacity: 1, scale: 1, duration: 2.2, ease: 'power3.out' },
      21.4
    );
    tl.fromTo(
      refs.extractQuoteCard.current,
      { y: 14, opacity: 0 },
      { y: 0, opacity: 1, duration: 2.0, ease: 'power2.out' },
      22.2
    );
    // Clean handoff from Extraction triplet into Graph nodes (Mercer -> FOUNDED -> QuantumBridge)
    tl.to(refs.extractionLayer.current, { opacity: 0, scale: 0.94, duration: 1.8, ease: 'power2.inOut' }, 25.8);
    tl.to(refs.graphLayer.current, { opacity: 1, duration: 1.8, ease: 'power2.inOut' }, 27.0);

    // -----------------------------------------------------------------------
    // 28 -> 38: CHAPTER 03 — KNOWLEDGE GRAPH (Expand to 6 nodes, 5 edges)
    // -----------------------------------------------------------------------
    tl.to(
      camera,
      { fx: 615, fy: 375, z: 0.98, duration: 5.5, ease: 'power2.inOut', onUpdate: applyCamera },
      28.2
    );
    ['ent_project_horizon', 'ent_atlas_reasoning_engine', 'ent_vertex_research', 'ent_nova_intelligence_platform'].forEach(
      (id, idx) => {
        const g = refs.nodeGroups.current[id];
        if (g) {
          tl.to(g, { opacity: 1, scale: 1, duration: 2.6, ease: 'back.out(1.4)' }, 29.0 + idx * 0.8);
        }
      }
    );
    ['edge_worked_on', 'edge_developed_atlas', 'edge_collaborated', 'edge_developed_nova'].forEach(
      (id, idx) => {
        const p = refs.edgePaths.current[id];
        const lbl = refs.edgeLabels.current[id];
        if (p) {
          tl.to(p, { opacity: 1, duration: 0.5, ease: 'none' }, 29.8 + idx * 0.8);
          tl.to(p, { strokeDashoffset: 0, duration: 3.0, ease: 'power2.out' }, 29.8 + idx * 0.8);
        }
        if (lbl) {
          tl.to(lbl, { opacity: 1, duration: 1.8, ease: 'power1.out' }, 31.0 + idx * 0.8);
        }
      }
    );

    // -----------------------------------------------------------------------
    // 38 -> 51: CHAPTER 04 — MULTI-HOP REASONING (Camera walks 3-hop path)
    // -----------------------------------------------------------------------
    tl.to(refs.reasoningQuestionBox.current, { opacity: 1, y: 0, duration: 2.2, ease: 'power2.out' }, 38);
    tl.to(refs.reasoningHopCard.current, { opacity: 1, y: 0, duration: 2.2, ease: 'power2.out' }, 38.6);
    // Focus Project Horizon
    tl.to(
      camera,
      { fx: 255, fy: 380, z: 1.42, duration: 2.5, ease: 'power2.inOut', onUpdate: applyCamera },
      38.2
    );
    // Hop 1: Project Horizon <- WORKED_ON -- Dr. Elena Mercer
    tl.to(
      camera,
      { fx: 332, fy: 325, z: 1.35, duration: 2.6, ease: 'power2.inOut', onUpdate: applyCamera },
      41.0
    );
    // Hop 2: Dr. Elena Mercer -- FOUNDED -> QuantumBridge Labs
    tl.to(
      camera,
      { fx: 520, fy: 318, z: 1.35, duration: 2.8, ease: 'power2.inOut', onUpdate: applyCamera },
      44.0
    );
    // Hop 3: QuantumBridge Labs -- DEVELOPED -> Atlas Reasoning Engine
    tl.to(
      camera,
      { fx: 738, fy: 305, z: 1.35, duration: 2.6, ease: 'power2.inOut', onUpdate: applyCamera },
      47.0
    );
    // Zoom out to frame full 3-hop path + Conclusion pill
    tl.to(
      camera,
      { fx: 545, fy: 320, z: 1.04, duration: 2.2, ease: 'power2.inOut', onUpdate: applyCamera },
      49.2
    );
    tl.to(
      refs.reasoningConclusionPill.current,
      { opacity: 1, scale: 1, duration: 1.8, ease: 'power2.out' },
      49.4
    );

    // Exit Chapter 04 UI overlays smoothly at 51
    tl.to(
      [refs.reasoningQuestionBox.current, refs.reasoningHopCard.current, refs.reasoningConclusionPill.current],
      { opacity: 0, duration: 1.8, ease: 'power2.inOut' },
      50.8
    );

    // -----------------------------------------------------------------------
    // 51 -> 61: CHAPTER 05 — EVIDENCE (Zoom into DEVELOPED -> Reified chain)
    // -----------------------------------------------------------------------
    tl.to(
      camera,
      { fx: 738, fy: 358, z: 1.32, duration: 3, ease: 'power2.inOut', onUpdate: applyCamera },
      51.2
    );
    tl.to(refs.evidenceLayer.current, { opacity: 1, y: 0, duration: 2.6, ease: 'power2.out' }, 52.2);
    tl.to(refs.evidenceLayer.current, { opacity: 0, y: 16, duration: 2, ease: 'power2.inOut' }, 59.8);

    // -----------------------------------------------------------------------
    // 61 -> 71: CHAPTER 06 — CONTRADICTIONS (Graph branches into sage & coral)
    // -----------------------------------------------------------------------
    tl.to(
      camera,
      { fx: 535, fy: 368, z: 1.18, duration: 3, ease: 'power2.inOut', onUpdate: applyCamera },
      61.2
    );
    tl.to(refs.conflictLayer.current, { opacity: 1, y: 0, duration: 2.6, ease: 'power2.out' }, 62.2);
    tl.to(refs.conflictLayer.current, { opacity: 0, y: 16, duration: 2, ease: 'power2.inOut' }, 69.8);

    // -----------------------------------------------------------------------
    // 71 -> 81: CHAPTER 07 — EVIDENCE STRESS LAB
    // -----------------------------------------------------------------------
    tl.to(
      camera,
      { fx: 550, fy: 365, z: 0.98, duration: 3, ease: 'power2.inOut', onUpdate: applyCamera },
      71.2
    );
    tl.to(refs.stressLayer.current, { opacity: 1, y: 0, duration: 2.6, ease: 'power2.out' }, 72.2);
    tl.to(refs.stressLayer.current, { opacity: 0, y: 16, duration: 2, ease: 'power2.inOut' }, 79.8);

    // -----------------------------------------------------------------------
    // 81 -> 89: CHAPTER 08 — INTELLIGENCE AMORTIZATION
    // -----------------------------------------------------------------------
    tl.to(refs.graphLayer.current, { opacity: 0.06, duration: 2.6, ease: 'power2.inOut' }, 81);
    tl.to(refs.amortizationLayer.current, { opacity: 1, y: 0, duration: 2.6, ease: 'power2.out' }, 81.8);
    tl.to(refs.amortizationLayer.current, { opacity: 0, y: -16, duration: 2, ease: 'power2.inOut' }, 87.8);

    // -----------------------------------------------------------------------
    // 89 -> 95: CHAPTER 09 — DIFFERENTIATION
    // -----------------------------------------------------------------------
    tl.to(refs.differentiationLayer.current, { opacity: 1, y: 0, duration: 2.2, ease: 'power2.out' }, 89.2);
    tl.to(refs.differentiationLayer.current, { opacity: 0, y: -16, duration: 1.8, ease: 'power2.inOut' }, 94.0);

    // -----------------------------------------------------------------------
    // 95 -> 100: CLOSING SCENE (Zoom out to full completed knowledge graph)
    // -----------------------------------------------------------------------
    tl.to(
      camera,
      { fx: 615, fy: 365, z: 0.88, duration: 3, ease: 'power2.inOut', onUpdate: applyCamera },
      94.8
    );
    tl.to(refs.graphLayer.current, { opacity: 0.55, duration: 2.6, ease: 'power2.out' }, 95.0);
    tl.to(refs.closingLayer.current, { opacity: 1, scale: 1, duration: 2.6, ease: 'power2.out' }, 95.6);

    // Connect ScrollTrigger to master timeline
    const st = ScrollTrigger.create({
      trigger: track,
      scroller,
      start: 'top top',
      end: 'bottom bottom',
      scrub: reducedMotion ? 0 : 0.75,
      animation: tl,
      onUpdate: (self) => {
        const p = self.progress;

        // Quantize progress display to 1% steps to avoid unnecessary React renders
        const bucket = Math.round(p * 100);
        if (bucket !== lastProgressBucketRef.current) {
          lastProgressBucketRef.current = bucket;
          setScrollProgress(p);
        }

        // Update discrete chapter index only when crossing threshold
        let nextChap = 0;
        for (let i = 0; i < DEMO_CHAPTERS.length; i++) {
          const ch = DEMO_CHAPTERS[i];
          if (p >= ch.startProgress && (p < ch.endProgress || i === DEMO_CHAPTERS.length - 1)) {
            nextChap = i;
            break;
          }
        }
        if (nextChap !== lastChapterRef.current) {
          lastChapterRef.current = nextChap;
          setActiveChapterIndex(nextChap);
        }

        // Update discrete reasoning hop during Chapter 04 (0.38 -> 0.51)
        const nextHop = p < 0.435 ? 0 : p < 0.468 ? 1 : 2;
        if (nextHop !== lastHopRef.current) {
          lastHopRef.current = nextHop;
          setActiveHopIndex(nextHop);
        }
      },
    });
    scrollTriggerRef.current = st;

    const updateViewportHeight = () => {
      if (scroller.clientHeight > 0) {
        setViewportHeight(scroller.clientHeight);
      }
    };
    updateViewportHeight();

    const resizeObserver = new ResizeObserver(() => {
      updateViewportHeight();
      lenis?.resize();
      ScrollTrigger.refresh();
    });
    resizeObserver.observe(scroller);
    resizeObserver.observe(track);

    return () => {
      resizeObserver.disconnect();
      st.kill();
      tl.kill();
      if (lenis) {
        gsap.ticker.remove(tickerFn);
        lenis.destroy();
      }
      lenisRef.current = null;
      scrollTriggerRef.current = null;
      masterTlRef.current = null;
    };
  }, [reducedMotion]);

  // Refresh ScrollTrigger & Lenis after viewportHeight DOM updates commit
  useEffect(() => {
    lenisRef.current?.resize();
    ScrollTrigger.refresh();
  }, [viewportHeight]);

  // Smooth scroll to a specific chapter
  const scrollToChapter = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(DEMO_CHAPTERS.length - 1, index));
      const ch = DEMO_CHAPTERS[clamped];
      const scroller = scrollerRef.current;
      const track = scrollTrackRef.current;
      if (!scroller || !track) return;

      setIsAutoplaying(false);
      const maxScroll = Math.max(1, track.scrollHeight - scroller.clientHeight);
      const targetProgress = CHAPTER_TARGET_OFFSETS[ch.id] ?? ch.startProgress;
      const targetY = targetProgress * maxScroll;

      if (lenisRef.current && !reducedMotion) {
        lenisRef.current.scrollTo(targetY, { duration: 1.05 });
      } else {
        scroller.scrollTo({ top: targetY, behavior: 'auto' });
      }
    },
    [reducedMotion]
  );

  // Cinematic Autoplay loop advancing the master timeline via scrollTop
  useEffect(() => {
    if (!isAutoplaying) return;
    const scroller = scrollerRef.current;
    const track = scrollTrackRef.current;
    if (!scroller || !track) return;

    let rafId = 0;
    let lastTime = performance.now();
    const totalDurationSec = reducedMotion ? 22 : 46;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const maxScroll = Math.max(1, track.scrollHeight - scroller.clientHeight);
      const speedPxPerSec = maxScroll / totalDurationSec;
      const nextY = scroller.scrollTop + speedPxPerSec * dt;

      if (nextY >= maxScroll - 2) {
        scroller.scrollTop = maxScroll;
        setIsAutoplaying(false);
        return;
      }

      scroller.scrollTop = nextY;
      ScrollTrigger.update();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    // Manual scroll or pointer interaction pauses autoplay immediately
    const pauseOnManual = () => {
      setIsAutoplaying(false);
    };
    scroller.addEventListener('wheel', pauseOnManual, { passive: true });
    scroller.addEventListener('touchstart', pauseOnManual, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      scroller.removeEventListener('wheel', pauseOnManual);
      scroller.removeEventListener('touchstart', pauseOnManual);
    };
  }, [isAutoplaying, reducedMotion]);

  const handleToggleAutoplay = useCallback(() => {
    const scroller = scrollerRef.current;
    const track = scrollTrackRef.current;
    if (scroller && track) {
      const maxScroll = Math.max(1, track.scrollHeight - scroller.clientHeight);
      if (!isAutoplaying && scroller.scrollTop >= maxScroll - 12) {
        scroller.scrollTop = 0;
      }
    }
    setIsAutoplaying((prev) => !prev);
  }, [isAutoplaying]);

  const handleReplay = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (lenisRef.current && !reducedMotion) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else {
      scroller.scrollTop = 0;
    }
    ScrollTrigger.update();
    setIsAutoplaying(true);
  }, [reducedMotion]);

  const handleToggleFullscreen = useCallback(async () => {
    const root = rootRef.current;
    if (!root) return;
    try {
      if (!document.fullscreenElement) {
        await root.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen may be blocked in headless or restricted contexts
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard navigation (scoped cleanly, ignoring inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleToggleAutoplay();
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        scrollToChapter(activeChapterIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scrollToChapter(activeChapterIndex - 1);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleReplay();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeChapterIndex,
    handleReplay,
    handleToggleAutoplay,
    handleToggleFullscreen,
    scrollToChapter,
  ]);

  const activeChapter = DEMO_CHAPTERS[activeChapterIndex] || DEMO_CHAPTERS[0];
  const showEditorialHeader =
    activeChapter.id !== 'opening' && activeChapter.id !== 'closing';

  return (
    <div
      ref={rootRef}
      className={`inside-noesis-root h-full w-full overflow-hidden ${
        reducedMotion ? 'reduced-motion' : ''
      }`}
    >
      {/* Editorial Chapter Headline (1 headline + 1 short sentence) */}
      {showEditorialHeader && (
        <header className="pointer-events-none absolute top-14 left-6 z-30 max-w-[300px] sm:max-w-[330px]">
          {activeChapter.navCode && (
            <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.2em] text-[#D97757]">
              Chapter {activeChapter.navCode} · {activeChapter.navLabel}
            </div>
          )}
          <h2 className="font-editorial text-[26px] sm:text-[32px] leading-[1.1] text-[#F0EEE6]">
            {activeChapter.headline}
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-snug text-[#A6A59F]">
            {activeChapter.subtitle}
          </p>
        </header>
      )}

      {/* Scoped Scroll Container */}
      <div
        ref={scrollerRef}
        className="inside-noesis-scroller h-full w-full overflow-y-auto"
        tabIndex={0}
        aria-label="Inside NOESIS interactive demonstration scroll region"
      >
        <div
          ref={scrollTrackRef}
          className="relative w-full"
          style={{ height: `${Math.round(viewportHeight * 10.5)}px` }}
        >
          {/* Sticky Persistent Visualization Viewport */}
          <div
            className="sticky top-0 w-full overflow-hidden"
            style={{ height: `${viewportHeight}px` }}
          >
            <PersistentStage
              stageRefs={stageRefs.current}
              activeChapterId={activeChapter.id}
              activeHopIndex={activeHopIndex}
              isAutoplaying={isAutoplaying}
              liveTelemetry={liveTelemetry}
              excludedDocs={excludedDocs}
              onToggleExcludedDoc={handleToggleExcludedDoc}
              onResetStressLab={handleResetStressLab}
              onReplay={handleReplay}
              onPlay={handleToggleAutoplay}
              onNavigateToInvestigation={onNavigateToInvestigation}
              onNavigateToAtlas={onNavigateToAtlas}
            />
          </div>
        </div>
      </div>

      {/* Persistent Presentation HUD & Chapter Progress Rail */}
      <PresentationControls
        activeChapterIndex={activeChapterIndex}
        scrollProgress={scrollProgress}
        isAutoplaying={isAutoplaying}
        isFullscreen={isFullscreen}
        reducedMotion={reducedMotion}
        liveTelemetry={liveTelemetry}
        onSelectChapter={scrollToChapter}
        onToggleAutoplay={handleToggleAutoplay}
        onReplay={handleReplay}
        onPrevChapter={() => scrollToChapter(activeChapterIndex - 1)}
        onNextChapter={() => scrollToChapter(activeChapterIndex + 1)}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onToggleReducedMotion={() => setReducedMotion((v) => !v)}
        onTriggerLive={() => void runLiveWalkthrough()}
        onSwitchIllustrated={switchToIllustrated}
      />
    </div>
  );
};

export default InsideNoesis;
