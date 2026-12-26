"""Aletheia Advisor Science Service.

The scientific layer behind the Aletheia AI Advisor: the computations the
advisor calls as tools. Two families live here:

- measurement: the COP/AODA measurement path (intervention-effect
  estimation from recorded outcomes), and
- optimization: Resolution Book recommendation (choosing a portfolio of
  interventions under budget and risk constraints).

The service computes and returns numbers with their uncertainty. It holds
no state, writes nothing, and authorizes nothing: every value it returns
is advisory input to a human decision recorded elsewhere.
"""

__version__ = "1.0.0"
