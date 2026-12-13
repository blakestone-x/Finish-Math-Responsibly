'use strict';
// Synthetic withdrawn credit and an unrelated review submission. No live comments.
const {createHash} = require('node:crypto');
const {steps} = require('../dist/walkthrough.json');
const base = 'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/';

function register(...comments) {
  const problem = 'other';
  if (!comments.length) return {schema:1,events:[],records:{},byProblem:{},byContributor:{}};
  const common = {problem,recorded:'2020-01-01',date:'unknown',basis:'discussion',
    evidence:'https://fixture.invalid/archive',note:'Synthetic decision'};
  const approvals = comments.map((id,i)=>({
    actor_id:20+i,url:base+'7#issuecomment-'+id,reasons:'Synthetic reasons'
  }));
  const events = [
    {...common,id:'root',type:'record',contributions:[
      {name:'Writer',role:'exposition',contribution:'Fixture contribution',source:'Fixture'}
    ]},
    {...common,id:'objection',type:'dispute',previous:'root'},
    {...common,id:'decision',type:'withdraw',previous:'objection',approvals}
  ];
  return {schema:1,events,records:{root:{status:'withdrawn',current:null,history:[0,1,2]}},
    byProblem:{[problem]:['root']},byContributor:{Writer:['root']}};
}

function reviews(comment) {
  if (!comment) return {claims:[],verified:[]};
  const payload = {...steps[0].event,id:'FMR-42',problem:'fixture'};
  const submission = createHash('sha256').update(JSON.stringify(payload,Object.keys(payload).sort())).digest('hex');
  const at = '2020-01-01T00:00:00Z';
  const event = {...payload,actor_id:1,at,url:base+'42#issuecomment-'+comment};
  return {claims:[{...payload,submission,submitted:at,updated:at,author:payload.actor,status:'submitted',
    approvals:{},novelty:null,events:[event]}], verified:[]};
}
module.exports = {register,reviews};
