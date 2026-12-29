import path from "node:path";
const local = (file) => path.resolve(file).replaceAll("\\","/");
export default {resolve:{alias:[
 {find:/^@wma\/(.+)$/,replacement:local("packages")+"/$1/src/index.ts"},
 {find:"ignore",replacement:process.env.TEST_IGNORE_PATH},
 {find:"vscode",replacement:local("vscode.ts")}
]},test:{globals:true}};
