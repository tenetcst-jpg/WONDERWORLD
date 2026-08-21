import type { StoryCandidate, StoryPlan } from './types.js';

export class GoldenStableStoryCompiler {
  readonly version = 'golden-story-compiler-1.0';

  compile(plan: StoryPlan): StoryCandidate {
    const [hero, companion, guide, challenger] = plan.characters;
    if (!hero || !companion || !guide || !challenger) throw new Error('Golden Stable plan requires four characters.');
    const palette = plan.dna.sensoryPalette;
    const pages = plan.pages.map(page => {
      const text = this.pageText(page.pageNumber, plan, hero.name, companion.name, guide.name, challenger.name);
      return {
        pageNumber: page.pageNumber,
        text,
        sceneDescription: `${page.sceneFocus}; ${palette[page.pageNumber % palette.length] ?? palette[0] ?? 'soft light'}; all named characters retain their approved visual identities.`,
        emotionalBeat: page.emotionalBeat,
        pronunciationWords: selectPronunciationWords(text)
      };
    });
    const signatureMoment = `${hero.name}, ${companion.name}, ${guide.name}, and ${challenger.name} moved in four different rhythms, yet every action joined the same glowing pattern. The path answered by lifting into the air like a ribbon of dawn, showing exactly how their changed plan had repaired the broken connection.`;
    return {
      title: `${hero.name} and the Path That Listened`,
      summary: `${hero.name} and three very different companions discover that a changing path can be restored only when each person notices, contributes, and changes the plan together.`,
      characters: plan.characters.map(character => ({ characterId: character.characterId, name: character.name, role: character.role, visualContinuity: character.visualContinuity })),
      pages,
      signatureMoment,
      ending: {
        cause: plan.dna.endingDesign.cause,
        change: plan.dna.endingDesign.change,
        resolution: plan.dna.endingDesign.resolution,
        emotionalPayoff: plan.dna.endingDesign.emotionalPayoff,
        futureSeed: plan.dna.endingDesign.futureSeed
      },
      parentSummary: 'A deterministic Golden Stable story about observation, flexible thinking, and teamwork shown through action rather than a spoken moral.'
    };
  }

  private pageText(page: number, plan: StoryPlan, hero: string, companion: string, guide: string, challenger: string): string {
    const setting = plan.pages[0]?.event.match(/in the (.+?) for/)?.[1] ?? 'glowing valley';
    const sensory = plan.dna.sensoryPalette;
    const paragraphs: Record<number, string> = {
      1: `${hero} stepped into the ${setting} while ${companion} hurried beside them, carrying a tool that clicked whenever the wind changed. ${sensory[0] ?? 'Silver light'} moved over the stones. They had come to keep a promise before sunset, but the path curled away from their feet and rearranged itself behind them. “That path just listened to our footsteps,” ${companion} whispered. Then a wooden sign blinked, turned upside down, and pointed toward a place that was not on any map.`,
      2: `${guide} waited beside a lantern tree, tracing the new bends with one careful finger. The guide knew the valley’s old routes, but not why they were changing today. Before anyone could ask more, the bridge ahead folded like paper and separated the village from its water garden. ${hero} tried the obvious trail. It returned them to the same lantern tree. ${companion} tried walking backward. The sign politely spun them around. Far away, the last open gate began to close.`,
      3: `${challenger} arrived at a run and proposed racing straight across the shifting stones. ${hero} noticed that every stone moved faster whenever someone rushed. ${companion} noticed a soft drumbeat beneath the path. They tested one step, then another. The stones slowed when their footsteps matched the hidden rhythm. ${challenger} frowned, then admitted the fast plan had made the valley more confused. A thin line of blue light appeared beneath the quietest stone.`,
      4: `${hero} changed the plan. ${guide} would hold the lantern where the blue line could be seen. ${companion} would tap the rhythm. ${challenger} would leap only when the stones settled. ${hero} would watch for the moment the path tried to change. Their first attempt lifted half the bridge, but a sharp gust scattered the rhythm. Instead of blaming anyone, they adjusted their places. The smallest click from ${companion}’s tool answered the wind, and the whole valley drew one bright breath.`,
      5: `${hero} gave the signal. ${companion} tapped, ${guide} raised the lantern, and ${challenger} crossed with patient, measured steps. ${hero} followed the blue line as it curved through the air. The bridge opened like a ribbon of dawn, carrying water back to the garden in sparkling loops. No one had solved it alone. Later, beneath the lantern tree, ${challenger} laughed at the upside-down sign and helped turn it right-side up. In its wooden corner, a tiny new arrow glowed toward a distant hill.`,
      6: `The final gate still trembled, so the four friends tried once more with one small change from each of them. ${guide} lowered the lantern, ${challenger} slowed the leap, ${companion} softened the beat, and ${hero} waited for the blue line to join all four shadows. This time the gate opened without a sound. Beyond it, the garden shone with ${sensory[1] ?? 'warm light'}, and a single unopened flower carried the same mysterious arrow as the sign. Beside it, four tiny seeds waited in a circle, as though the garden remembered every helpful choice they had made.`
    };
    const contentPage = plan.dna.pageCount === 4 && page === 4 ? 5 : page;
    return paragraphs[contentPage] ?? paragraphs[5]!;
  }
}

function selectPronunciationWords(text: string): string[] {
  const candidates = text.match(/[A-Za-z]{7,}/g) ?? [];
  return [...new Set(candidates.map(word => word.toLowerCase()))].slice(0, 5);
}
