export const workspace = {workspaceFolders: [] as any[]};
export const commands = {registerCommand: (_:string, cb:any) => cb};
export const window = {showInformationMessage: (_:string, options:any) => {details=options.detail}};
export let details="";
