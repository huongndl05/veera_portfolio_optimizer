const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/us-data');
module.exports = adapt(handler);
