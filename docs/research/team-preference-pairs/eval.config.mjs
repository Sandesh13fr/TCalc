import path from 'node:path';
export default {resolve:{alias:[
 {find:/^@wma\/(.+)$/,replacement:path.resolve("packages").replaceAll("\\","/")+"/$1/src/index.ts"},
 {find:"ignore",replacement:process.env.TEST_IGNORE_PATH}
]},test:{globals:true}};
