export const defaultSecurity = Object.freeze({
  mode:'adaptive', tab:true, fullscreen:true, split:true, clipboard:true,
  shuffleQuestions:true, shuffleOptions:true, watermark:true, logging:true,
  grace:3, threshold:2
});
export const legacySecurity = {...defaultSecurity,mode:'strict',grace:3,threshold:3,shuffleQuestions:false,shuffleOptions:false};
export const screenModes=['adaptive','strict','disabled'];
