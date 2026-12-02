type Blocker = {
  start(type:"prevent-app-suspension"):number;
  stop(id:number):boolean;
  isStarted(id:number):boolean;
};
export class KeepAwake {
  private id:number|null=null;
  private blocker:Blocker;
  constructor(blocker:Blocker){this.blocker=blocker;}
  get active(){return this.id!==null&&this.blocker.isStarted(this.id);}
  set(enabled:boolean):boolean{
    if(enabled){
      if(!this.active)this.id=this.blocker.start("prevent-app-suspension");
      if(!this.active)throw new Error("System sleep prevention could not be started.");
    }else if(this.id!==null){
      if(this.active)this.blocker.stop(this.id);
      if(this.active)throw new Error("System sleep prevention could not be released.");
      this.id=null;
    }
    return this.active;
  }
}
