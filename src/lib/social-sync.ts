export type SocialMutation =
  | { type: 'like'; eventId: string; liked: boolean; likeCount?: number }
  | { type: 'follow'; promoterId: string; following: boolean; followers?: number };

type Listener = (mutation: SocialMutation) => void;

const listeners = new Set<Listener>();

export function publishSocialMutation(mutation: SocialMutation) {
  listeners.forEach((listener) => listener(mutation));
}

export function subscribeSocialMutations(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}


type BlockMutation = {userId:string;blocked:boolean};
const blockListeners=new Set<(mutation:BlockMutation)=>void>();
export function publishBlockMutation(mutation:BlockMutation){
  blockListeners.forEach(listener=>listener(mutation));
}
export function subscribeBlockMutations(listener:(mutation:BlockMutation)=>void){
  blockListeners.add(listener);
  return ()=>{blockListeners.delete(listener);};
}
