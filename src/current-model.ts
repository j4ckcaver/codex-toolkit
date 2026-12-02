import {defaults,type WatchOptions,type ModelOption} from "./watch-options.ts";
export type CurrentModel = {model:string|null; effort:string|null};
export function readCurrentModel(thread:any):CurrentModel {
  return {model:typeof thread?.model==="string"&&thread.model?thread.model:null,effort:typeof thread?.reasoningEffort==="string"&&thread.reasoningEffort?thread.reasoningEffort:null};
}
export function initialWatchOptions(current:CurrentModel,saved:WatchOptions|undefined,models:ModelOption[]):WatchOptions {
  const model=current.model??"";
  const available=models.find(m=>m.model===model);
  return {...defaults,...saved,model,effort:available&&current.effort&&available.efforts.includes(current.effort)?current.effort:""};
}
