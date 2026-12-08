# NRW-60 & Real-World Reference Annotation Review Package (R-03 Preparation)

> **Provenance Notice**: All reference annotations and expected benchmark answers below are `agent_authored_reference` 
> (derived directly from the 15 authentic Wikimedia CC BY-SA 4.0 corpus excerpts prior to executing NOESIS extraction). 
> They are **not yet independently human-validated**. Use this document to record independent human audit decisions.

## Dataset Hashes
- `datasets/real_world/source_manifest.json` SHA-256: `31b4d8341831313c459b11757923df8bbb50e4ef257ca21f9e859f376d9662d8`
- `datasets/real_world/reference_annotations.json` SHA-256: `b68b52a377de6e0cd3e45850cf6b7096433ae022455fd2106e6ac387b4d3b804`
- `datasets/benchmarks/nrw60.json` SHA-256: `eaee883e5e7e8c1fc32145100021cc72f95f53e37dff8abb2c34d82db34f3180`

## Natural Contradiction Audit
- Original target quota: `4` | Found naturally: `0`
- Disclosure: Systematic inspection of all 15 Wikipedia corpus extracts (scientific, corporate, technology) found 0 genuine inter-document or intra-document conflicting factual claims in NOESIS's predicate schema. Documented temporal discontinuations (RISpec support dropped 2016 in CORP_004) and funding rejections (UPenn grant rejections in SCI_005) do not form opposing AFFIRMED vs NEGATED claims on the same assertion. Zero synthetic contradictions were fabricated; the 4 contradiction slots in NRW-60 were honestly reallocated before benchmark execution.

## Reviewer Instructions
For each claim and question below, verify:
1. Does the verbatim quote literally support the SPO triple, polarity, modality, and temporal scope?
2. Is any out-of-ontology simplification misleading or ambiguous?
3. Record `[ ] APPROVE  [ ] REVISE  [ ] REJECT`, Reviewer ID, and any disagreement note.

---

## Part I: Document-Level Reference Claims

### SCI_001 — AlphaFold (`scientific`)

1. **DeepMind** `[DEVELOPED]` **AlphaFold** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:150]`: "AlphaFold is an artificial intelligence (AI) program developed by DeepMind, a subsidiary of Alphabet, which performs predictions of protein structure."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **AlphaFold** `[USES]` **Big Fantastic Database** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1104:1401]`: "One of the biggest sources of the training data was the custom-built Big Fantastic Database of 65,983,866 protein families, represented as multiple sequence alignments and Hidden Markov models, covering 2,204,359,010 protein sequences from reference databases, metagenomes, and metatranscriptomes."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### SCI_002 — Demis Hassabis (`scientific`)

1. **Demis Hassabis** `[FOUNDED]` **DeepMind** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[110:273]`: "He is the chairman and co-founder of Google DeepMind and the chief scientist of Alphabet, as well as the chief executive officer and co-founder of Isomorphic Labs."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Demis Hassabis** `[EMPLOYED_BY]` **Alphabet Inc.** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[110:273]`: "He is the chairman and co-founder of Google DeepMind and the chief scientist of Alphabet, as well as the chief executive officer and co-founder of Isomorphic Labs."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Demis Hassabis** `[FOUNDED]` **Isomorphic Labs** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[110:273]`: "He is the chairman and co-founder of Google DeepMind and the chief scientist of Alphabet, as well as the chief executive officer and co-founder of Isomorphic Labs."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Demis Hassabis** `[COLLABORATED_WITH]` **John M. Jumper** (polarity=`affirmed`, temporal=`2024`, modality=`certain`)
   - Quote `[319:474]`: "In 2024, Hassabis and John M. Jumper were jointly awarded the Nobel Prize in Chemistry for their AI research contributions to protein structure prediction."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### SCI_003 — Jennifer Doudna (`scientific`)

1. **Jennifer Doudna** `[EMPLOYED_BY]` **University of California, Berkeley** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[325:419]`: "She is the Li Ka Shing Chancellor's Chair Professor at the University of California, Berkeley."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Jennifer Doudna** `[EMPLOYED_BY]` **Howard Hughes Medical Institute** (polarity=`affirmed`, temporal=`1997`, modality=`certain`)
   - Quote `[420:501]`: "She has been an investigator with the Howard Hughes Medical Institute since 1997."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Jennifer Doudna** `[COLLABORATED_WITH]` **Emmanuelle Charpentier** (polarity=`affirmed`, temporal=`2012`, modality=`certain`)
   - Quote `[502:783]`: "In 2012, Doudna and Emmanuelle Charpentier were the first to propose that CRISPR-Cas9 (enzymes from bacteria that control microbial immunity) could be used for programmable editing of genomes, which has been called one of the most significant discoveries in the history of biology."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Jennifer Doudna** `[COLLABORATED_WITH]` **Emmanuelle Charpentier** (polarity=`affirmed`, temporal=`2020`, modality=`certain`)
   - Quote `[194:324]`: "She received the 2020 Nobel Prize in Chemistry, with Emmanuelle Charpentier, "for the development of a method for genome editing.""
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **Jennifer Doudna** `[WORKED_ON]` **CRISPR-Cas9** (polarity=`affirmed`, temporal=`2012`, modality=`certain`)
   - Quote `[502:783]`: "In 2012, Doudna and Emmanuelle Charpentier were the first to propose that CRISPR-Cas9 (enzymes from bacteria that control microbial immunity) could be used for programmable editing of genomes, which has been called one of the most significant discoveries in the history of biology."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### SCI_004 — Emmanuelle Charpentier (`scientific`)

1. **Jennifer Doudna** `[EMPLOYED_BY]` **University of California, Berkeley** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[384:600]`: "In 2020, Charpentier and American biochemist Jennifer Doudna of the University of California, Berkeley, were awarded the Nobel Prize in Chemistry "for the development of a method for genome editing" (through CRISPR)."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Jennifer Doudna** `[COLLABORATED_WITH]` **Emmanuelle Charpentier** (polarity=`affirmed`, temporal=`2020`, modality=`certain`)
   - Quote `[384:600]`: "In 2020, Charpentier and American biochemist Jennifer Doudna of the University of California, Berkeley, were awarded the Nobel Prize in Chemistry "for the development of a method for genome editing" (through CRISPR)."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Emmanuelle Charpentier** `[EMPLOYED_BY]` **Max Planck Institute for Infection Biology** (polarity=`affirmed`, temporal=`2015`, modality=`certain`)
   - Quote `[167:267]`: "She has served as a director at the Max Planck Institute for Infection Biology in Berlin since 2015."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Max Planck Institute for Infection Biology** `[LOCATED_IN]` **Berlin** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[167:267]`: "She has served as a director at the Max Planck Institute for Infection Biology in Berlin since 2015."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **Emmanuelle Charpentier** `[FOUNDED]` **Max Planck Unit for the Science of Pathogens** (polarity=`affirmed`, temporal=`2018`, modality=`certain`)
   - Quote `[268:383]`: "Three years later, she founded an independent research institute, the Max Planck Unit for the Science of Pathogens."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
6. **Emmanuelle Charpentier** `[WORKED_ON]` **CRISPR-Cas9** (polarity=`affirmed`, temporal=`2020`, modality=`certain`)
   - Quote `[384:600]`: "In 2020, Charpentier and American biochemist Jennifer Doudna of the University of California, Berkeley, were awarded the Nobel Prize in Chemistry "for the development of a method for genome editing" (through CRISPR)."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### SCI_005 — Katalin Karikó (`scientific`)

1. **Katalin Karikó** `[COLLABORATED_WITH]` **Drew Weissman** (polarity=`affirmed`, temporal=`2023`, modality=`certain`)
   - Quote `[364:491]`: "Karikó received the Nobel Prize in Physiology or Medicine in 2023 for her work, along with American immunologist Drew Weissman."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Katalin Karikó** `[COLLABORATED_WITH]` **Drew Weissman** (polarity=`affirmed`, temporal=`2023`, modality=`certain`)
   - Quote `[1580:1700]`: "Together with Weissman, she holds United States patents for the application of non-immunogenic, nucleoside-modified RNA."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Katalin Karikó** `[WORKED_ON]` **mRNA** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:234]`: "Katalin "Kati" Karikó (born 17 January 1955) is a Hungarian and American biochemist who specializes in ribonucleic acid (RNA)-mediated mechanisms, particularly in vitro-transcribed messenger RNA (mRNA) for protein replacement therapy."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Katalin Karikó** `[EMPLOYED_BY]` **University of Pennsylvania** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[882:1133]`: "While Karikó has also been associated with the University of Pennsylvania, which would benefit financially from her eventual discovery, the university had actively discouraged her from pursuing research by underfunding and deprioritizing work on mRNA."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **Katalin Karikó** `[EMPLOYED_BY]` **University of Szeged** (polarity=`affirmed`, temporal=`2021`, modality=`certain`)
   - Quote `[756:881]`: "In 2021, she received an honorary doctorate from the University of Szeged in Hungary, where she has since become a professor."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
6. **University of Pennsylvania** `[FUNDED]` **Katalin Karikó** (polarity=`negated`, temporal=`None`, modality=`certain`)
   - Quote `[882:1133]`: "While Karikó has also been associated with the University of Pennsylvania, which would benefit financially from her eventual discovery, the university had actively discouraged her from pursuing research by underfunding and deprioritizing work on mRNA."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
7. **Katalin Karikó** `[FOUNDED]` **RNARx** (polarity=`affirmed`, temporal=`2006`, modality=`certain`)
   - Quote `[492:549]`: "Karikó co-founded and was CEO of RNARx from 2006 to 2013."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
8. **Katalin Karikó** `[EMPLOYED_BY]` **BioNTech** (polarity=`affirmed`, temporal=`2013-2022`, modality=`certain`)
   - Quote `[550:695]`: "From 2013 to 2022, she was associated with BioNTech RNA Pharmaceuticals, first as a vice president and promoted to senior vice president in 2019."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### CORP_001 — Google DeepMind (`corporate`)

1. **DeepMind** `[DEVELOPED]` **AlphaFold** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1306:1490]`: "In 2020, DeepMind made significant advances in the problem of protein folding with AlphaFold, which achieved state of the art records on benchmark tests for protein folding prediction."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Google** `[ACQUIRED]` **DeepMind** (polarity=`affirmed`, temporal=`2014`, modality=`certain`)
   - Quote `[188:389]`: "Founded in the UK on 15 November 2010, a few weeks after its incorporation, it was acquired by Google in 2014, and merged with Google AI's Google Brain division to become Google DeepMind in April 2023."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **DeepMind** `[LOCATED_IN]` **London** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[390:515]`: "The company is headquartered in London, with research centres in the United States, Canada, France, Germany, and Switzerland."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **DeepMind** `[DEVELOPED]` **AlphaGo** (polarity=`affirmed`, temporal=`2016`, modality=`certain`)
   - Quote `[778:941]`: "It made headlines in 2016 after its AlphaGo program beat Lee Sedol, a Go world champion, in a five-game match, which was later featured in the documentary AlphaGo."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **DeepMind** `[DEVELOPED]` **AlphaZero** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[942:1123]`: "A more general program, AlphaZero, beat the most powerful programs playing go, chess and shogi (Japanese chess) after a few days of play against itself using reinforcement learning."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
6. **DeepMind** `[DEVELOPED]` **Gemini** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1662:1923]`: "Google DeepMind has become responsible for the development of two large language model families: the proprietary Gemini and open-weight Gemma, as well as other generative AI models, such as Imagen (text-to-image), Veo (text-to-video), and Lyria (text-to-music)."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
7. **DeepMind** `[DEVELOPED]` **Gemma** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1662:1923]`: "Google DeepMind has become responsible for the development of two large language model families: the proprietary Gemini and open-weight Gemma, as well as other generative AI models, such as Imagen (text-to-image), Veo (text-to-video), and Lyria (text-to-music)."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### CORP_002 — Nvidia (`corporate`)

1. **Nvidia** `[LOCATED_IN]` **Santa Clara, California** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:124]`: "Nvidia Corporation (, en-VID-ee-ə) is an American multinational technology company headquartered in Santa Clara, California."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Jensen Huang** `[FOUNDED]` **Nvidia** (polarity=`affirmed`, temporal=`1993`, modality=`certain`)
   - Quote `[384:517]`: "Founded in 1993 by Jensen Huang, Chris Malachowsky, and Curtis Priem, Nvidia is among the largest companies by market capitalization."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Chris Malachowsky** `[FOUNDED]` **Nvidia** (polarity=`affirmed`, temporal=`1993`, modality=`certain`)
   - Quote `[384:517]`: "Founded in 1993 by Jensen Huang, Chris Malachowsky, and Curtis Priem, Nvidia is among the largest companies by market capitalization."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Curtis Priem** `[FOUNDED]` **Nvidia** (polarity=`affirmed`, temporal=`1993`, modality=`certain`)
   - Quote `[384:517]`: "Founded in 1993 by Jensen Huang, Chris Malachowsky, and Curtis Priem, Nvidia is among the largest companies by market capitalization."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### CORP_003 — Arm Holdings (`corporate`)

1. **Arm Holdings** `[LOCATED_IN]` **Cambridge** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:239]`: "Arm Holdings plc is a British semiconductor and software design company headquartered in Cambridge, whose primary business is the design of central processing unit (CPU) cores that implement the ARM architecture family of instruction sets."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Nvidia** `[USES]` **Arm Holdings** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1614:1720]`: "While competing in GPUs, Qualcomm, Samsung and Nvidia all have combined their GPUs with Arm-licensed CPUs."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### CORP_004 — Pixar (`corporate`)

1. **Pixar** `[LOCATED_IN]` **Emeryville, California** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:203]`: "Pixar (), doing business as Pixar Animation Studios, is an American animation studio based in Emeryville, California, known for its critically and commercially successful computer-animated feature films."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Steve Jobs** `[FUNDED]` **Pixar** (polarity=`affirmed`, temporal=`1986`, modality=`certain`)
   - Quote `[519:683]`: "It was known as the Graphics Group before its spin-off as a corporation in 1986, with funding from Apple co-founder Steve Jobs, who became its majority shareholder."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Walt Disney Company** `[ACQUIRED]` **Pixar** (polarity=`affirmed`, temporal=`2006`, modality=`certain`)
   - Quote `[781:869]`: "Disney announced its acquisition of Pixar in January 2006, and completed it in May 2006."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Pixar** `[DEVELOPED]` **RenderMan** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[870:963]`: "Pixar is best known for its feature films, technologically powered by its RenderMan software."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **RenderMan** `[USES]` **RenderMan Interface Specification** (polarity=`affirmed`, temporal=`1988`, modality=`certain`)
   - Quote `[964:1158]`: "RenderMan began as Pixar's implementation of the industry-standard RenderMan Interface Specification (RISpec) image-rendering API, which came out in 1988; support for RISpec was dropped in 2016."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### CORP_005 — Genentech (`corporate`)

1. **Genentech** `[LOCATED_IN]` **South San Francisco, California** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:106]`: "Genentech, Inc. is an American biotechnology corporation headquartered in South San Francisco, California."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Robert A. Swanson** `[FOUNDED]` **Genentech** (polarity=`affirmed`, temporal=`1976`, modality=`certain`)
   - Quote `[413:514]`: "The company was founded in 1976 by venture capitalist Robert A. Swanson and biochemist Herbert Boyer."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Herbert Boyer** `[FOUNDED]` **Genentech** (polarity=`affirmed`, temporal=`1976`, modality=`certain`)
   - Quote `[413:514]`: "The company was founded in 1976 by venture capitalist Robert A. Swanson and biochemist Herbert Boyer."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **Herbert Boyer** `[COLLABORATED_WITH]` **Stanley Norman Cohen** (polarity=`affirmed`, temporal=`1973`, modality=`certain`)
   - Quote `[595:815]`: "In 1973, Boyer and his colleague Stanley Norman Cohen demonstrated that restriction enzymes could be used as "scissors" to cut DNA fragments of interest from one source, to be ligated into a similarly cut plasmid vector."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **Genentech** `[ACQUIRED]` **Tanox** (polarity=`affirmed`, temporal=`2006`, modality=`certain`)
   - Quote `[1559:1622]`: "In 2006 Genentech acquired Tanox in its first acquisition deal."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
6. **Tanox** `[DEVELOPED]` **Xolair** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1623:1797]`: "Tanox had started developing Xolair and development was completed in collaboration with Novartis and Genentech; the acquisition allowed Genentech to keep more of the revenue."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
7. **Genentech** `[COLLABORATED_WITH]` **Novartis** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1623:1797]`: "Tanox had started developing Xolair and development was completed in collaboration with Novartis and Genentech; the acquisition allowed Genentech to keep more of the revenue."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
8. **Roche** `[ACQUIRED]` **Genentech** (polarity=`affirmed`, temporal=`2009`, modality=`certain`)
   - Quote `[1798:1972]`: "In March 2009, Roche fully acquired Genentech and made it a wholly owned subsidiary by buying all remaining shares it did not already control for approximately $46.8 billion."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### TECH_001 — Python (programming language) (`technology`)

1. **Guido van Rossum** `[DEVELOPED]` **Python** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[365:471]`: "Guido van Rossum began working on Python in the late 1980s as a successor to the ABC programming language."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### TECH_002 — PyTorch (`technology`)

1. **Meta Platforms** `[DEVELOPED]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:151]`: "PyTorch is an open-source deep learning library, originally developed by Meta Platforms and currently developed with support from the Linux Foundation."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Linux Foundation** `[FUNDED]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[0:151]`: "PyTorch is an open-source deep learning library, originally developed by Meta Platforms and currently developed with support from the Linux Foundation."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **PyTorch** `[USES]` **CUDA** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[426:581]`: "PyTorch allows for automatic parallelization of training and, internally, implements CUDA bindings that speed training further by leveraging GPU resources."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
4. **ChatGPT** `[USES]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1092:1247]`: "A number of commercial deep learning systems are built on top of PyTorch, including ChatGPT, Tesla Autopilot, Uber's Pyro, and Hugging Face's Transformers."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
5. **Tesla Autopilot** `[USES]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1092:1247]`: "A number of commercial deep learning systems are built on top of PyTorch, including ChatGPT, Tesla Autopilot, Uber's Pyro, and Hugging Face's Transformers."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
6. **Pyro** `[USES]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1092:1247]`: "A number of commercial deep learning systems are built on top of PyTorch, including ChatGPT, Tesla Autopilot, Uber's Pyro, and Hugging Face's Transformers."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
7. **Hugging Face's Transformers** `[USES]` **PyTorch** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[1092:1247]`: "A number of commercial deep learning systems are built on top of PyTorch, including ChatGPT, Tesla Autopilot, Uber's Pyro, and Hugging Face's Transformers."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### TECH_003 — CUDA (`technology`)

1. **Nvidia** `[DEVELOPED]` **CUDA** (polarity=`affirmed`, temporal=`2004`, modality=`certain`)
   - Quote `[0:409]`: "CUDA (originally an acronym for Compute Unified Device Architecture) is a proprietary parallel computing platform and application programming interface (API) developed by Nvidia that allows software to use certain types of graphics processing units (GPUs) for accelerated general-purpose processing, significantly broadening their utility in artificial intelligence, scientific and high-performance computing."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **CUDA** `[USES]` **C** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[765:910]`: "CUDA is written in the C programming language, but is designed to work with other programming languages including C++, Fortran, Python and Julia."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### TECH_004 — Linux kernel (`technology`)

1. **Linus Torvalds** `[DEVELOPED]` **Linux kernel** (polarity=`affirmed`, temporal=`1991`, modality=`certain`)
   - Quote `[109:280]`: "The kernel was created by Linus Torvalds in 1991 and was soon adopted as the kernel for the GNU operating system (OS), which was created to be a free replacement for Unix."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Linux kernel** `[USES]` **C** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[498:628]`: "Most of the kernel code is written in C as supported by the GNU Compiler Collection (GCC), which has extensions beyond standard C."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Android** `[USES]` **Linux kernel** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[396:497]`: "One such Linux kernel operating system is Android, which is used in many mobile and embedded devices."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### TECH_005 — Kubernetes (`technology`)

1. **Google** `[DEVELOPED]` **Kubernetes** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[144:314]`: "Originally designed by Google, the project is now maintained by a worldwide community of contributors, and the trademark is held by the Cloud Native Computing Foundation."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
2. **Kubernetes** `[USES]` **containerd** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[762:833]`: "It works with various container runtimes, such as containerd and CRI-O."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
3. **Kubernetes** `[USES]` **CRI-O** (polarity=`affirmed`, temporal=`None`, modality=`certain`)
   - Quote `[762:833]`: "It works with various container runtimes, such as containerd and CRI-O."
   - Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

---

## Part II: NRW-60 Benchmark Questions & Expected Outcomes

### NRW-001 (`direct` | `scientific`)
- Question: Who developed AlphaFold?
- Expected Answers: `['DeepMind']`
- Supporting Source Docs: `['SCI_001', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-002 (`direct` | `scientific`)
- Question: What dataset was AlphaFold 2 trained on?
- Expected Answers: `['Big Fantastic Database']`
- Supporting Source Docs: `['SCI_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-003 (`direct` | `scientific`)
- Question: Who founded Isomorphic Labs?
- Expected Answers: `['Demis Hassabis']`
- Supporting Source Docs: `['SCI_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-004 (`direct` | `scientific`)
- Question: Where is the Max Planck Institute for Infection Biology located?
- Expected Answers: `['Berlin']`
- Supporting Source Docs: `['SCI_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-005 (`direct` | `scientific`)
- Question: Which company did Katalin Karikó co-found?
- Expected Answers: `['RNARx']`
- Supporting Source Docs: `['SCI_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-006 (`direct` | `corporate`)
- Question: Where is Nvidia headquartered?
- Expected Answers: `['Santa Clara, California']`
- Supporting Source Docs: `['CORP_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-007 (`direct` | `corporate`)
- Question: Who acquired Pixar?
- Expected Answers: `['Walt Disney Company']`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-008 (`direct` | `corporate`)
- Question: Who founded Genentech?
- Expected Answers: `['Robert A. Swanson', 'Herbert Boyer']`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-009 (`direct` | `corporate`)
- Question: Which company acquired Genentech?
- Expected Answers: `['Roche']`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-010 (`direct` | `corporate`)
- Question: Where is Arm Holdings headquartered?
- Expected Answers: `['Cambridge']`
- Supporting Source Docs: `['CORP_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-011 (`direct` | `corporate`)
- Question: Who funded Pixar?
- Expected Answers: `['Steve Jobs']`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-012 (`direct` | `technology`)
- Question: Who developed Python?
- Expected Answers: `['Guido van Rossum']`
- Supporting Source Docs: `['TECH_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-013 (`direct` | `technology`)
- Question: Who developed PyTorch?
- Expected Answers: `['Meta Platforms']`
- Supporting Source Docs: `['TECH_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-014 (`direct` | `technology`)
- Question: Who developed CUDA?
- Expected Answers: `['Nvidia']`
- Supporting Source Docs: `['TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-015 (`direct` | `technology`)
- Question: Who originally designed Kubernetes?
- Expected Answers: `['Google']`
- Supporting Source Docs: `['TECH_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-016 (`direct` | `technology`)
- Question: What programming language is CUDA written in?
- Expected Answers: `['C']`
- Supporting Source Docs: `['TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-017 (`two_hop` | `scientific`)
- Question: Who founded the organization that developed AlphaFold?
- Expected Answers: `['Demis Hassabis']`
- Supporting Source Docs: `['SCI_001', 'SCI_002', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-018 (`two_hop` | `scientific`)
- Question: Which company acquired the organization that developed AlphaFold?
- Expected Answers: `['Google']`
- Supporting Source Docs: `['SCI_001', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-019 (`two_hop` | `scientific`)
- Question: Where is the organization that developed AlphaFold headquartered?
- Expected Answers: `['London']`
- Supporting Source Docs: `['SCI_001', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-020 (`two_hop` | `scientific`)
- Question: Which organization employs Jennifer Doudna's CRISPR-Cas9 collaborator?
- Expected Answers: `['Max Planck Institute for Infection Biology']`
- Supporting Source Docs: `['SCI_003', 'SCI_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-021 (`two_hop` | `scientific`)
- Question: Where is the institute that employs Emmanuelle Charpentier located?
- Expected Answers: `['Berlin']`
- Supporting Source Docs: `['SCI_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-022 (`two_hop` | `scientific`)
- Question: Which organizations employed the co-founder of RNARx?
- Expected Answers: `['University of Pennsylvania', 'University of Szeged', 'BioNTech']`
- Supporting Source Docs: `['SCI_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-023 (`two_hop` | `corporate`)
- Question: Who founded the company that developed CUDA?
- Expected Answers: `['Jensen Huang', 'Chris Malachowsky', 'Curtis Priem']`
- Supporting Source Docs: `['CORP_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-024 (`two_hop` | `corporate`)
- Question: Where is the company that developed CUDA headquartered?
- Expected Answers: `['Santa Clara, California']`
- Supporting Source Docs: `['CORP_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-025 (`two_hop` | `corporate`)
- Question: Who funded the studio that developed RenderMan?
- Expected Answers: `['Steve Jobs']`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-026 (`two_hop` | `corporate`)
- Question: Which company acquired the studio that developed RenderMan?
- Expected Answers: `['Walt Disney Company']`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-027 (`two_hop` | `corporate`)
- Question: Who founded the biotechnology company acquired by Roche?
- Expected Answers: `['Robert A. Swanson', 'Herbert Boyer']`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-028 (`two_hop` | `technology`)
- Question: Which container runtimes are used by the orchestration system designed by Google?
- Expected Answers: `['containerd', 'CRI-O']`
- Supporting Source Docs: `['TECH_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-029 (`two_hop` | `technology`)
- Question: Which company developed the parallel computing platform used by PyTorch?
- Expected Answers: `['Nvidia']`
- Supporting Source Docs: `['TECH_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-030 (`three_hop` | `technology`)
- Question: Who founded the company that developed the parallel computing platform used by PyTorch?
- Expected Answers: `['Jensen Huang', 'Chris Malachowsky', 'Curtis Priem']`
- Supporting Source Docs: `['CORP_002', 'TECH_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-031 (`three_hop` | `technology`)
- Question: Where is the developer of the parallel computing platform used by PyTorch located?
- Expected Answers: `['Santa Clara, California']`
- Supporting Source Docs: `['CORP_002', 'TECH_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-032 (`three_hop` | `technology`)
- Question: Which systems use the deep learning library that relies on CUDA developed by Nvidia?
- Expected Answers: `['ChatGPT', 'Tesla Autopilot', 'Pyro', "Hugging Face's Transformers"]`
- Supporting Source Docs: `['TECH_002', 'TECH_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-033 (`three_hop` | `scientific`)
- Question: What dataset is used by the AI program whose developer was acquired by Google?
- Expected Answers: `['Big Fantastic Database']`
- Supporting Source Docs: `['SCI_001', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-034 (`three_hop` | `scientific`)
- Question: What dataset is used by the protein prediction program developed by Demis Hassabis's company?
- Expected Answers: `['Big Fantastic Database']`
- Supporting Source Docs: `['SCI_001', 'SCI_002', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-035 (`three_hop` | `scientific`)
- Question: Where is the institute located that employs Jennifer Doudna's CRISPR-Cas9 collaborator?
- Expected Answers: `['Berlin']`
- Supporting Source Docs: `['SCI_003', 'SCI_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-036 (`three_hop` | `corporate`)
- Question: Which specification was originally used by the rendering software developed by the studio that Steve Jobs funded?
- Expected Answers: `['RenderMan Interface Specification']`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-037 (`three_hop` | `corporate`)
- Question: Which product was started by the company acquired by Roche's acquisition target Genentech?
- Expected Answers: `['Xolair']`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-038 (`three_hop` | `corporate`)
- Question: Who collaborated with the co-founder of the company acquired by Google?
- Expected Answers: `['John M. Jumper']`
- Supporting Source Docs: `['SCI_002', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-039 (`three_hop` | `technology`)
- Question: Which container runtimes are used by the orchestration system originally designed by the acquirer of DeepMind?
- Expected Answers: `['containerd', 'CRI-O']`
- Supporting Source Docs: `['CORP_001', 'TECH_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-040 (`temporal` | `corporate`)
- Question: Which company did Google acquire in 2014?
- Expected Answers: `['DeepMind']`
- Temporal Constraint: `2014`
- Supporting Source Docs: `['CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-041 (`temporal` | `corporate`)
- Question: Which company did Genentech acquire in 2006?
- Expected Answers: `['Tanox']`
- Temporal Constraint: `2006`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-042 (`temporal` | `corporate`)
- Question: Who acquired Pixar in 2006?
- Expected Answers: `['Walt Disney Company']`
- Temporal Constraint: `2006`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-043 (`temporal` | `scientific`)
- Question: Which organization employed Katalin Karikó from 2013 to 2022?
- Expected Answers: `['BioNTech']`
- Temporal Constraint: `2013-2022`
- Supporting Source Docs: `['SCI_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-044 (`temporal` | `scientific`)
- Question: Who collaborated with Jennifer Doudna in 2012?
- Expected Answers: `['Emmanuelle Charpentier']`
- Temporal Constraint: `2012`
- Supporting Source Docs: `['SCI_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-045 (`temporal` | `corporate`)
- Question: Who founded Nvidia in 1993?
- Expected Answers: `['Jensen Huang', 'Chris Malachowsky', 'Curtis Priem']`
- Temporal Constraint: `1993`
- Supporting Source Docs: `['CORP_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-046 (`verification` | `scientific`)
- Question: Did DeepMind develop AlphaFold?
- Expected Answers: `['AlphaFold']`
- Expected Verified: `True`
- Supporting Source Docs: `['SCI_001', 'CORP_001']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-047 (`verification` | `corporate`)
- Question: Did Roche acquire Genentech?
- Expected Answers: `['Genentech']`
- Expected Verified: `True`
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-048 (`verification` | `technology`)
- Question: Does PyTorch use CUDA?
- Expected Answers: `['CUDA']`
- Expected Verified: `True`
- Supporting Source Docs: `['TECH_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-049 (`verification` | `corporate`)
- Question: Did Steve Jobs fund Pixar?
- Expected Answers: `['Pixar']`
- Expected Verified: `True`
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-050 (`verification` | `scientific`)
- Question: Did the University of Pennsylvania fund Katalin Karikó?
- Expected Answers: `[]`
- Expected Verified: `False`
- Supporting Source Docs: `['SCI_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-051 (`verification` | `technology`)
- Question: Did Nvidia develop PyTorch?
- Expected Answers: `[]`
- Expected Verified: `False`
- Supporting Source Docs: `['CORP_002', 'TECH_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-052 (`source_ablation` | `scientific`)
- Question: Who founded Isomorphic Labs?
- Baseline Expected: `['Demis Hassabis']`
- Excluded Docs: `['SCI_002']` -> Post-Ablation Expected: `[]` (`insufficient_evidence`)
- Supporting Source Docs: `['SCI_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-053 (`source_ablation` | `scientific`)
- Question: Who collaborated with Jennifer Doudna in 2020?
- Baseline Expected: `['Emmanuelle Charpentier']`
- Excluded Docs: `['SCI_003']` -> Post-Ablation Expected: `['Emmanuelle Charpentier']` (`success`)
- Supporting Source Docs: `['SCI_003', 'SCI_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-054 (`source_ablation` | `corporate`)
- Question: Who acquired Pixar?
- Baseline Expected: `['Walt Disney Company']`
- Excluded Docs: `['CORP_004']` -> Post-Ablation Expected: `[]` (`insufficient_evidence`)
- Supporting Source Docs: `['CORP_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-055 (`source_ablation` | `corporate`)
- Question: Which company acquired Genentech?
- Baseline Expected: `['Roche']`
- Excluded Docs: `['CORP_005']` -> Post-Ablation Expected: `[]` (`insufficient_evidence`)
- Supporting Source Docs: `['CORP_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-056 (`source_ablation` | `technology`)
- Question: Who developed the Linux kernel?
- Baseline Expected: `['Linus Torvalds']`
- Excluded Docs: `['TECH_004']` -> Post-Ablation Expected: `[]` (`insufficient_evidence`)
- Supporting Source Docs: `['TECH_004']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-057 (`abstain_unanswerable` | `scientific`)
- Question: Who founded OpenAI?
- Expected Answers: `[]`
- Expected Abstain: `True`
- Supporting Source Docs: `[]`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-058 (`abstain_unanswerable` | `corporate`)
- Question: Did Nvidia acquire Arm Holdings?
- Expected Answers: `[]`
- Expected Abstain: `True`
- Supporting Source Docs: `['CORP_002', 'CORP_003']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-059 (`abstain_unanswerable` | `technology`)
- Question: Who developed TensorFlow?
- Expected Answers: `[]`
- Expected Abstain: `True`
- Supporting Source Docs: `['TECH_002']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`

### NRW-060 (`abstain_unanswerable` | `scientific`)
- Question: Who founded Moderna?
- Expected Answers: `[]`
- Expected Abstain: `True`
- Supporting Source Docs: `['SCI_005']`
- Reviewer Decision: `[ ] APPROVE  [ ] REVISE  [ ] REJECT` | Disagreement / Note: `________________`
