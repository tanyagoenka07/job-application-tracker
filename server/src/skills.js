/** Skills the keyword matcher knows. Format: name | other spellings | related skills that earn part credit. */
const RAW = `
JavaScript|js,ecmascript,es6|TypeScript
TypeScript|ts|JavaScript
Python||
Java||Kotlin
Kotlin||Java
C++|cpp|C
C#|csharp,c sharp|Java
Go|golang,Golang|
Rust||C++
PHP||
Ruby||
Swift||
Scala||Java
R language|r programming|
SQL||MySQL,PostgreSQL
HTML|html5|
CSS|css3|Tailwind CSS
React|react.js,reactjs|Next.js
Next.js|nextjs,next js|React
Angular|angularjs,angular.js|React,Vue
Vue|vue.js,vuejs|React
Redux|redux toolkit,zustand|React
Tailwind CSS|tailwind,tailwindcss|CSS
Bootstrap||CSS
Node.js|nodejs,node js,node|
Express|express.js,expressjs,Express.js,ExpressJS|Node.js
NestJS|nest.js|Node.js,Express
Django|django rest framework,drf|FastAPI,Flask
FastAPI|fast api|Django,Flask
Flask||FastAPI,Django
Spring Boot|spring,springboot|
.NET|dotnet,asp.net|
REST APIs|rest api,restful,restful apis,rest,apis|
GraphQL||REST APIs
gRPC||REST APIs
WebSockets|websocket,socket.io|
Microservices|microservice,micro-services|
MongoDB|mongo,mongoose|
PostgreSQL|postgres|MySQL,SQL
MySQL||PostgreSQL,SQL
NoSQL||MongoDB
Redis||
Elasticsearch|elastic search,opensearch|
Kafka|apache kafka,rabbitmq|
Firebase|firestore|
AWS|amazon web services,ec2,s3,lambda|Azure,GCP
Azure|microsoft azure|AWS,GCP
GCP|google cloud,google cloud platform|AWS,Azure
Docker|containers,containerization|
Kubernetes|k8s|Docker
Terraform|infrastructure as code|
CI/CD|ci cd,continuous integration,github actions,jenkins,gitlab ci|
Linux|unix|
Git|version control|GitHub
GitHub||Git
Postman||
Jest|mocha,vitest,unit testing,unit tests|
Selenium|cypress,playwright|
Agile|scrum|
Jira||
Figma||
Machine learning|ml|scikit-learn
Deep learning|neural networks|PyTorch,TensorFlow
NLP|natural language processing|
Generative AI|genai,gen ai,llm,llms,large language models|LangChain,RAG
RAG|retrieval augmented generation,retrieval-augmented generation|LangChain
LangChain||RAG,LangGraph
LangGraph||LangChain
AI agents|llm agents,agentic,agentic ai|LangGraph
Prompt engineering|prompting|
Vector databases|vector database,vector db,pinecone,chroma,weaviate|FAISS
FAISS||Vector databases
PyTorch||TensorFlow
TensorFlow|keras|PyTorch
scikit-learn|sklearn,scikit learn|
Pandas||NumPy
NumPy||Pandas
OpenCV|computer vision|MediaPipe
MediaPipe||OpenCV
Data structures and algorithms|data structures,algorithms,dsa|
Object-oriented programming|oop,oops,object oriented programming,object-oriented|
System design|distributed systems|
Operating systems||
Computer networks|networking|
Authentication|oauth,jwt|
Celery||
Tableau||Power BI
Power BI|powerbi|Tableau
Excel|Microsoft Excel,MS Excel|
Spark|pyspark,PySpark,Apache Spark|
Airflow||
Android||Kotlin
React Native||React
Flutter||
Communication|communication skills|
Problem solving|problem-solving|
Teamwork|collaboration,collaborate|
Cybersecurity|cyber security,information security|
`;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const SKILLS = RAW.trim().split('\n').map((line) => {
  const [name, aliases, related] = line.split('|');
  const words = [name, ...aliases.split(',').filter(Boolean)];
  // "Go" and "Express" are ordinary words, so they need their capital letter.
  const strict = ['Go', 'Express', 'Spark', 'Excel', 'Swift', 'Rust'].includes(name);
  const alternatives = words.map(escape).sort((a, b) => b.length - a.length).join('|');
  return {
    name,
    related: related.split(',').filter(Boolean),
    pattern: new RegExp(`(?<![\\w+#.])(?:${alternatives})(?![\\w+#]|\\.\\w)`, strict ? '' : 'i'),
  };
});

export const findSkills = (text) => SKILLS.filter((s) => s.pattern.test(text));
