'use strict';
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {defineSecret,defineString}=require('firebase-functions/params');
const {onDocumentCreated}=require('firebase-functions/v2/firestore');
const {runPhotoJob}=require('./nutrition-worker');
const {estimatePhoto}=require('./openai-photo');
initializeApp();

const key=defineSecret('OPENAI_API_KEY');
const model=defineString('NUTRITION_OPENAI_MODEL',{default:'gpt-5.4-mini'});
const region=defineString('NUTRITION_FUNCTION_REGION',{description:'Region of the production Firestore database'});
exports.estimateNutritionPhoto=onDocumentCreated({
 document:'users/{uid}/nutritionAnalysisRequests/{revision}',
 region,secrets:[key],maxInstances:3,timeoutSeconds:60,retry:false,
},event=>runPhotoJob({
 db:getFirestore(),uid:event.params.uid,revision:event.params.revision,
 estimatePhoto:jpeg=>estimatePhoto(jpeg,{key:key.value(),model:model.value()}),
}));
