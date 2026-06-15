const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/vn-data');
module.exports = adapt(handler);
